import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import { verifyAccessToken, __resetOidcCacheForTests } from '@/lib/oidc';

const ISSUER = 'https://auth.example.test/application/o/dash/';
const CLIENT_ID = 'utka-cli';
const KID = 'test-kid';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = publicKey.export({ format: 'jwk' }) as crypto.JsonWebKey;

function sign(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid: KID }) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signingInput = `${encode(header)}.${encode(claims)}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
  return `${signingInput}.${signature}`;
}

function validClaims(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: 'hashed-user-id',
    email: 'd@example.test',
    name: 'Danya',
    exp: now + 300,
    iat: now - 5,
    ...overrides,
  };
}

function fetchStub(jwks = [{ ...publicJwk, kid: KID, alg: 'RS256', use: 'sig' }]) {
  return vi.fn(async (url: string) => {
    if (url.includes('openid-configuration')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ issuer: ISSUER, jwks_uri: 'https://auth.example.test/jwks' }),
      } as unknown as Response;
    }
    if (url === 'https://auth.example.test/jwks') {
      return { ok: true, status: 200, json: async () => ({ keys: jwks }) } as unknown as Response;
    }
    return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  __resetOidcCacheForTests();
});

describe('access token verification', () => {
  it('accepts a correctly signed token', async () => {
    const result = await verifyAccessToken(sign(validClaims()), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });

    expect(result).toMatchObject({ sub: 'hashed-user-id', email: 'd@example.test' });
  });

  it('rejects a token for another audience', async () => {
    const result = await verifyAccessToken(sign(validClaims({ aud: 'someone-else' })), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('rejects an expired token', async () => {
    const now = Math.floor(Date.now() / 1000);
    const result = await verifyAccessToken(sign(validClaims({ exp: now - 1 })), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('rejects a token from another issuer', async () => {
    const result = await verifyAccessToken(sign(validClaims({ iss: 'https://evil.example' })), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('rejects a token signed by a different key', async () => {
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const claims = validClaims();
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${encode({ alg: 'RS256', kid: KID })}.${encode(claims)}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(input), other.privateKey).toString('base64url');

    const result = await verifyAccessToken(`${input}.${signature}`, {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('refuses an unsigned token', async () => {
    // `alg: none` is the classic downgrade; the allowlist is what stops it.
    const result = await verifyAccessToken(sign(validClaims(), { alg: 'none' }), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('rejects a token without a subject', async () => {
    const claims: Record<string, unknown> = validClaims();
    delete claims.sub;
    const result = await verifyAccessToken(sign(claims), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('rejects garbage input without throwing', async () => {
    const result = await verifyAccessToken('not-a-token', {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: fetchStub() });
    expect(result).toBeNull();
  });

  it('fails closed when the provider is unreachable', async () => {
    const failing = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const result = await verifyAccessToken(sign(validClaims()), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl: failing });
    expect(result).toBeNull();
  });

  it('retries discovery once when the token names an unknown key', async () => {
    const fetchImpl = fetchStub();
    const result = await verifyAccessToken(sign(validClaims(), { alg: 'RS256', kid: 'rotated' }), {
      issuer: ISSUER,
      clientId: CLIENT_ID,
    }, { fetchImpl });

    // The stub only publishes one key, so the token stays rejected — but the
    // refresh happened, which is what routine key rotation needs.
    expect(result).toBeNull();
    expect((fetchImpl as any).mock.calls.filter((call: string[]) => String(call[0]).includes('jwks')).length).toBeGreaterThan(1);
  });
});
