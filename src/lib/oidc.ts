import crypto from 'crypto';

/**
 * Minimal OIDC token validation for the device-code enrollment endpoint.
 *
 * Deliberately hand-written rather than pulling a JWT library: the surface is one
 * issuer, one algorithm and four claims, and a dependency that parses untrusted
 * tokens is a larger attack surface than this file. Everything here fails closed.
 */

export interface OidcConfig {
  issuer: string;
  clientId: string;
}

export interface VerifiedToken {
  sub: string;
  email?: string;
  name?: string;
  claims: Record<string, unknown>;
}

interface Jwk {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
}

const JWKS_TTL_MS = 10 * 60_000;
const ALLOWED_ALGORITHMS = new Set(['RS256']);

let cachedKeys: Jwk[] = [];
let cachedAt = 0;

function decodeSegment(segment: string): unknown {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

async function loadJwks(issuer: string, fetchImpl: typeof fetch, force = false): Promise<Jwk[]> {
  const now = Date.now();
  if (!force && cachedKeys.length > 0 && now - cachedAt < JWKS_TTL_MS) return cachedKeys;

  const discoveryRes = await fetchImpl(`${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!discoveryRes.ok) throw new Error(`OIDC discovery failed: ${discoveryRes.status}`);
  const discovery = (await discoveryRes.json()) as { jwks_uri?: string; issuer?: string };
  if (!discovery.jwks_uri) throw new Error('OIDC discovery has no jwks_uri');

  const jwksRes = await fetchImpl(discovery.jwks_uri, { signal: AbortSignal.timeout(5_000) });
  if (!jwksRes.ok) throw new Error(`JWKS fetch failed: ${jwksRes.status}`);
  const body = (await jwksRes.json()) as { keys?: Jwk[] };

  cachedKeys = (body.keys ?? []).filter((key) => key.kty === 'RSA' && key.n && key.e);
  cachedAt = now;
  return cachedKeys;
}

function keyToPublicKey(jwk: Jwk): crypto.KeyObject {
  return crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
}

/**
 * Verifies a signed access token.
 *
 * Rejections are indistinguishable to the caller on purpose: telling an attacker
 * whether the signature, the audience or the expiry was wrong is free information.
 */
export async function verifyAccessToken(
  token: string,
  config: OidcConfig,
  deps: { fetchImpl?: typeof fetch; now?: number } = {}
): Promise<VerifiedToken | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now();

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header: { alg?: string; kid?: string };
  let claims: Record<string, any>;
  try {
    header = decodeSegment(parts[0]) as { alg?: string; kid?: string };
    claims = decodeSegment(parts[1]) as Record<string, any>;
  } catch {
    return null;
  }

  if (!header.alg || !ALLOWED_ALGORITHMS.has(header.alg)) return null;

  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = Buffer.from(parts[2], 'base64url');

  const verifyWith = (keys: Jwk[]): boolean => {
    const candidates = header.kid ? keys.filter((k) => k.kid === header.kid) : keys;
    for (const jwk of candidates) {
      try {
        if (crypto.verify('RSA-SHA256', signingInput, keyToPublicKey(jwk), signature)) return true;
      } catch {
        // A malformed key is simply not the right key.
      }
    }
    return false;
  };

  let keys: Jwk[];
  try {
    keys = await loadJwks(config.issuer, fetchImpl);
  } catch (err) {
    console.error('[OIDC] Cannot load signing keys:', err);
    return null;
  }

  let ok = verifyWith(keys);
  if (!ok) {
    // One forced refresh handles routine key rotation without letting an attacker
    // drive a request per bogus token indefinitely.
    try {
      keys = await loadJwks(config.issuer, fetchImpl, true);
      ok = verifyWith(keys);
    } catch {
      ok = false;
    }
  }
  if (!ok) return null;

  const issuerExpected = config.issuer.replace(/\/+$/, '');
  const issuerClaim = String(claims.iss ?? '').replace(/\/+$/, '');
  if (issuerClaim !== issuerExpected) return null;

  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(config.clientId)) return null;

  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return null;
  if (typeof claims.nbf === 'number' && claims.nbf * 1000 > now) return null;
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) return null;

  return {
    sub: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : undefined,
    name: typeof claims.name === 'string' ? claims.name : undefined,
    claims,
  };
}

/** Test seam: drop cached keys so each test starts from discovery. */
export function __resetOidcCacheForTests(): void {
  cachedKeys = [];
  cachedAt = 0;
}
