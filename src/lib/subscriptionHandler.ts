import db from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { subTokenLookupKeys } from '@/lib/subToken';
import { legacySubscriptionPath } from '@/lib/legacySubscriptionPath';
import { deviceSubscriptionPath } from '@/lib/deviceSubscriptionPath';
import { isKnownToken, isTokenCacheWarm } from '@/lib/tokenCache';
import { allowTokenFetch, isBlocked, recordFailure, retryAfterSeconds } from '@/lib/subRateLimit';
import type {
  ProcessSubOptions,
  ProcessSubResult,
  SubscriptionWithRelations,
} from '@/lib/subscriptionTypes';

export type { ProcessSubOptions, ProcessSubResult } from '@/lib/subscriptionTypes';

/**
 * Legacy subscription tokens are UUIDv4 by construction: the column default and
 * `regenerateTokenAction` both mint them. A word token normalises to letters
 * only, so the two shapes do not collide in practice — but "in practice" is not
 * a guarantee, and skipping the normalised lookup for UUID-shaped input makes it
 * one.
 */
const LEGACY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEGACY_UUID_COMPACT = /^[0-9a-f]{32}$/i;

function isLegacyTokenShape(token: string): boolean {
  return LEGACY_UUID.test(token) || LEGACY_UUID_COMPACT.test(token);
}

function notFound(): ProcessSubResult {
  return {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ error: 'Not found' }),
  };
}

function tooManyRequests(retryAfter: number): ProcessSubResult {
  return {
    status: 429,
    headers: {
      'Content-Type': 'application/json',
      'Retry-After': String(retryAfter),
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify({ error: 'Too many requests' }),
  };
}

/**
 * Strips the credential out of a URL before it reaches a log line.
 *
 * Access logs and debug logs outlive incidents and get pasted into chats; a
 * working subscription token in one of them is a credential leak with no expiry.
 */
function redactPath(url: string): string {
  try {
    const segments = new URL(url, 'http://localhost').pathname.split('/').filter(Boolean);
    if (segments.length === 0) return '/';
    const named = segments.slice(0, -1);
    const last = segments[segments.length - 1] ?? '';
    return `/${[...named, `<token:${last.length}>`].join('/')}`;
  } catch {
    return '<unparsable url>';
  }
}

/**
 * Extracts the token from the request path.
 *
 * Deliberately identical to the pre-device-model behaviour: `SUB_PATH` is
 * honoured first, then the `/s/`, `/sub/` and `/api/sub/` conventions, and a
 * `.yaml`/`.yml` suffix is stripped. Changing this would break links already
 * installed in clients.
 */
function resolveToken(slug: string[], settings: Record<string, string>): string | null {
  const subPathParts = (settings.SUB_PATH || '/[token]').split('/').filter(Boolean);

  let token: string | null = null;

  if (slug.length === subPathParts.length) {
    let matches = true;
    for (let i = 0; i < subPathParts.length; i++) {
      if (subPathParts[i] === '[token]') {
        token = slug[i];
      } else if (subPathParts[i] !== slug[i]) {
        matches = false;
        break;
      }
    }
    if (!matches) token = null;
  }

  if (!token) {
    if (slug.length === 1) {
      token = slug[0];
    } else if (slug.length === 2 && (slug[0] === 's' || slug[0] === 'sub')) {
      token = slug[1];
    } else if (slug.length === 3 && slug[0] === 'api' && (slug[1] === 's' || slug[1] === 'sub')) {
      token = slug[2];
    }
  }

  if (token) {
    if (token.endsWith('.yaml')) {
      token = token.slice(0, -5);
    } else if (token.endsWith('.yml')) {
      token = token.slice(0, -4);
    }
  }

  return token;
}

const SUBSCRIPTION_INCLUDE = { user: true, inbounds: { include: { node: true, nodeInbound: true } } } as const;

/**
 * Finds a subscription by whatever the client actually sent.
 *
 * The normalised key is tried first so separator variants, case changes and
 * look-alike alphabets all resolve to the same row; the legacy exact-token
 * column is the fallback and stays untouched for UUID tokens.
 */
async function findSubscription(token: string): Promise<SubscriptionWithRelations | null> {
  if (!isLegacyTokenShape(token)) {
    const keys = subTokenLookupKeys(token);
    if (keys.length > 0) {
      const byKey = await db.subscription.findFirst({
        where: { tokenKey: { in: keys } },
        include: SUBSCRIPTION_INCLUDE,
      });
      if (byKey) return byKey;
    }
  }

  return db.subscription.findUnique({ where: { token }, include: SUBSCRIPTION_INCLUDE });
}

/**
 * Routes a subscription request to the delivery path that owns its row.
 *
 * The decision comes from the database row, never from the shape of the token:
 * a legacy row always executes the untouched legacy path, so no new check can
 * reach an already-installed client.
 */
export async function processSubscription(options: ProcessSubOptions): Promise<ProcessSubResult> {
  const { url, slug, headers, clientIp = 'unknown' } = options;

  const headerGet = (name: string): string => {
    const val = headers[name.toLowerCase()] ?? headers[name];
    if (val === undefined) return '';
    if (Array.isArray(val)) return val[0] || '';
    return val || '';
  };

  const userAgent = headerGet('user-agent') || 'unknown';
  console.log(`[DEBUG ROUTE] ${redactPath(url)} | Slug: ${slug.length} segment(s) | User-Agent: ${userAgent}`);

  // An address that has spent its miss budget is refused before any parsing or
  // query: that is the whole point of the budget.
  if (isBlocked(clientIp)) {
    return tooManyRequests(retryAfterSeconds(clientIp));
  }

  if (!slug || slug.length === 0) {
    return notFound();
  }

  const settings = await getSettings();
  const token = resolveToken(slug, settings);

  if (!token) {
    return notFound();
  }

  if (!allowTokenFetch(token)) {
    return tooManyRequests(60);
  }

  const sub = await findSubscription(token);

  if (!sub) {
    // A key the cache knows but the row lookup missed means a revoked or
    // suspended device still polling; that is expected behaviour, not a scan, so
    // it must not consume the address's budget.
    const known = isTokenCacheWarm() && isKnownToken(token.replace(/[^a-z]/gi, '').toLowerCase());
    if (!known) recordFailure(clientIp);
    return notFound();
  }

  switch (sub.state) {
    case 'LEGACY':
    case undefined:
    case null:
      return legacySubscriptionPath({ ...options, clientIp, settings, sub });

    case 'SUSPENDED':
      // The token is valid, so telling the holder that the device is paused
      // leaks nothing; a bare 404 here would look like a broken link.
      return {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: 'This device is paused. Confirm it in the Utka dashboard to resume access.\n',
      };

    case 'REVOKED':
      // Identical to an unknown token on purpose: no oracle for stale links.
      return notFound();

    case 'ACTIVE':
      return deviceSubscriptionPath({ ...options, clientIp, settings, sub });

    default:
      console.error(`[Sub] Subscription ${sub.id} has unknown state ${JSON.stringify(sub.state)}`);
      return notFound();
  }
}
