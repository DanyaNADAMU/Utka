import { NextResponse } from 'next/server';

/**
 * Sign-in metadata for browserless clients.
 *
 * Public on purpose: a machine that has no credential yet must be able to learn
 * where to authenticate. It exposes the issuer, the public client id and the
 * scopes — nothing secret, and nothing that is not already in the provider's
 * discovery document.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  // The CLI device flow lives on its own Authentik application, so its issuer
  // differs from the one NextAuth uses. Falling back keeps a single-application
  // deployment working, but the two must not be confused: the audience check
  // would reject every token issued by the wrong app.
  const issuer = process.env.AUTHENTIK_CLI_ISSUER || process.env.AUTHENTIK_ISSUER;
  const clientId = process.env.AUTHENTIK_CLI_CLIENT_ID || 'utka-cli';

  if (!issuer) {
    return NextResponse.json({ error: 'OIDC is not configured' }, { status: 503 });
  }

  return NextResponse.json(
    {
      issuer: issuer.replace(/\/+$/, ''),
      client_id: clientId,
      scopes: 'openid email profile',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
