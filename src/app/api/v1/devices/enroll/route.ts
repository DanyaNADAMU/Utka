import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { createDevice } from '@/lib/deviceService';
import { verifyAccessToken } from '@/lib/oidc';
import { getSettings } from '@/lib/settings';
import { buildSubscriptionUrl } from '@/lib/subscriptionUrl';

/**
 * Enrolls a device on behalf of a browserless host.
 *
 * The caller presents a short-lived Authentik access token obtained through the
 * device authorization grant (RFC 8628). The token never becomes the subscription
 * credential: it is verified here, used to establish which account this is, and
 * dropped. What the machine keeps is an opaque Utka token that the identity
 * provider knows nothing about — which is the whole point of ADR-0001.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  // The CLI device flow lives on its own Authentik application, so its issuer
  // differs from the one NextAuth uses. Falling back keeps a single-application
  // deployment working, but the two must not be confused: the audience check
  // would reject every token issued by the wrong app.
  const issuer = process.env.AUTHENTIK_CLI_ISSUER || process.env.AUTHENTIK_ISSUER;
  if (!issuer) {
    return NextResponse.json({ error: 'OIDC is not configured' }, { status: 503 });
  }

  const header = request.headers.get('authorization') ?? '';
  const accessToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!accessToken) {
    return NextResponse.json({ error: 'Missing access token' }, { status: 401 });
  }

  const verified = await verifyAccessToken(accessToken, {
    issuer,
    clientId: process.env.AUTHENTIK_CLI_CLIENT_ID || 'utka-cli',
  });
  if (!verified) {
    return NextResponse.json({ error: 'Invalid access token' }, { status: 401 });
  }

  let label: string | undefined;
  try {
    const body = (await request.json()) as { label?: unknown };
    if (typeof body.label === 'string') label = body.label.slice(0, 64);
  } catch {
    // An empty body is fine: the device simply gets the default name.
  }

  // The account is created on first enrollment if the panel was never visited —
  // identity is already proven by the token, so refusing would only force a
  // pointless browser round-trip.
  const user = await db.user.upsert({
    where: { authentikId: verified.sub },
    update: {
      email: verified.email ?? undefined,
      name: verified.name ?? undefined,
    },
    create: {
      authentikId: verified.sub,
      email: verified.email ?? null,
      name: verified.name ?? null,
      role: 'USER',
    },
  });

  const result = await createDevice({ userId: user.id, label, via: 'CLI', role: user.role === 'ADMIN' ? 'ADMIN' : 'USER' });

  if (!result.ok) {
    const status =
      result.error === 'DEVICE_MODEL_DISABLED' ? 409
      : result.error === 'DEVICE_LIMIT_REACHED' ? 409
      : result.error === 'NO_ACTIVE_NODE' ? 503
      : 400;
    return NextResponse.json({ error: result.error }, { status });
  }

  const settings = await getSettings();
  const url = buildSubscriptionUrl(result.token ?? '', settings.SUB_PATH);

  return NextResponse.json(
    {
      subscription_id: result.subscriptionId,
      token: result.token,
      url,
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
