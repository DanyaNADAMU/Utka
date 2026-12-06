import db from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { revokeDevice } from '@/lib/deviceService';

/**
 * Revokes devices of accounts that were deactivated or demoted in Authentik.
 *
 * Delivery never calls the identity provider, so without this sweep a user removed
 * from Authentik keeps a working subscription forever — the panel is not in the
 * request path and cannot notice.
 *
 * Matching is by email. The OIDC provider is configured with `sub_mode:
 * hashed_user_id`, so `profile.sub` is a hash the core API cannot reverse; email is
 * the only field both sides share. The consequence is honest and documented: a user
 * whose email changed in Authentik and who still holds an ACTIVE device will be
 * revoked on the next sweep, which is the safe direction.
 */

export interface AuthentikUser {
  pk: number | string;
  username?: string;
  email?: string | null;
  is_active?: boolean;
  groups?: Array<string | number>;
}

export interface AuthentikGroup {
  pk: number | string;
  name?: string;
  is_superuser?: boolean;
}

export interface SyncSummary {
  skipped: boolean;
  examined: number;
  revoked: number;
  reason?: string;
}

const PAGE_SIZE = 200;

function baseUrl(): string | null {
  if (process.env.AUTHENTIK_URL) return process.env.AUTHENTIK_URL.replace(/\/+$/, '');
  const issuer = process.env.AUTHENTIK_ISSUER;
  if (!issuer) return null;
  try {
    return new URL(issuer).origin;
  } catch {
    return null;
  }
}

async function fetchPage<T>(url: string, token: string, fetchImpl: typeof fetch): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page < 50; page += 1) {
    const res = await fetchImpl(`${url}?page=${page}&page_size=${PAGE_SIZE}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Authentik API answered ${res.status} for ${url}`);
    const body = (await res.json()) as { results?: T[]; pagination?: { next?: number | null } };
    const results = body.results ?? [];
    items.push(...results);
    if (results.length < PAGE_SIZE || !body.pagination?.next) break;
  }
  return items;
}

/** Group names whose members must not hold devices, compared case-insensitively. */
const BLOCKING_GROUP = 'guests';

export async function syncAuthentikUsers(
  deps: { fetchImpl?: typeof fetch } = {}
): Promise<SyncSummary> {
  const settings = await getSettings();
  if (settings.AUTHENTIK_SYNC_ENABLED !== 'true') {
    return { skipped: true, examined: 0, revoked: 0 };
  }

  const base = baseUrl();
  const token = process.env.AUTHENTIK_API_TOKEN;
  if (!base || !token) {
    return { skipped: true, examined: 0, revoked: 0, reason: 'AUTHENTIK_NOT_CONFIGURED' };
  }

  const fetchImpl = deps.fetchImpl ?? fetch;

  let users: AuthentikUser[];
  let groups: AuthentikGroup[];
  try {
    users = await fetchPage<AuthentikUser>(`${base}/api/v3/core/users/`, token, fetchImpl);
    groups = await fetchPage<AuthentikGroup>(`${base}/api/v3/core/groups/`, token, fetchImpl);
  } catch (err) {
    // A provider outage must not revoke anyone: absent evidence is not evidence.
    console.error('[AuthentikSync] Fetch failed, leaving devices untouched:', err);
    return { skipped: false, examined: 0, revoked: 0, reason: 'FETCH_FAILED' };
  }

  const blockedGroupIds = new Set(
    groups
      .filter((group) => (group.name ?? '').toLowerCase() === BLOCKING_GROUP)
      .map((group) => String(group.pk))
  );

  const blockedEmails = new Set<string>();
  for (const user of users) {
    const email = user.email?.trim().toLowerCase();
    if (!email) continue;

    const blocked =
      user.is_active === false ||
      (user.groups ?? []).some((group) => blockedGroupIds.has(String(group)));

    if (blocked) blockedEmails.add(email);
  }

  if (blockedEmails.size === 0) {
    return { skipped: false, examined: 0, revoked: 0 };
  }

  const candidates = await db.subscription.findMany({
    where: { state: 'ACTIVE' },
    include: { user: true },
  });

  let revoked = 0;
  for (const sub of candidates) {
    const email = sub.user?.email?.trim().toLowerCase();
    if (!email || !blockedEmails.has(email)) continue;
    await revokeDevice(sub.id);
    revoked += 1;
  }

  if (revoked > 0) {
    console.warn(`[AuthentikSync] Revoked ${revoked} device(s) of deactivated accounts`);
  }

  return { skipped: false, examined: candidates.length, revoked };
}

/** Interval guard used by the core loop so a slow sweep cannot pile up. */
let lastRunAt = 0;
const DEFAULT_INTERVAL_MS = 15 * 60_000;

export async function maybeSyncAuthentikUsers(now = Date.now()): Promise<void> {
  const intervalMinutes = Number(process.env.AUTHENTIK_SYNC_INTERVAL_MINUTES) || 0;
  const intervalMs = intervalMinutes > 0 ? intervalMinutes * 60_000 : DEFAULT_INTERVAL_MS;
  if (now - lastRunAt < intervalMs) return;

  lastRunAt = now;
  try {
    await syncAuthentikUsers();
  } catch (err) {
    console.error('[AuthentikSync] Sweep failed:', err);
  }
}

export function __resetAuthentikSyncForTests(): void {
  lastRunAt = 0;
}
