import { describe, it, expect, vi } from 'vitest';
import { enrollDevice } from '@/cli/deviceFlow';

/**
 * The device flow is the only path that reaches the identity provider from a
 * machine, so these tests pin two properties: the access token is used exactly
 * once (for enrollment) and never returned, and a pending authorization is polled
 * without ever being mistaken for success.
 */

function fakeFetch(overrides: Partial<Record<string, () => Response>> = {}) {
  let polls = 0;
  return vi.fn(async (url: string, init?: RequestInit) => {
    const body = String(init?.body ?? '');

    if (url.endsWith('/api/v1/auth/info')) {
      return json({ issuer: 'https://auth.example.test/application/o/utka/', client_id: 'utka-cli', scopes: 'openid email profile' });
    }
    if (url.includes('openid-configuration')) {
      return json({
        device_authorization_endpoint: 'https://auth.example.test/application/o/device/',
        token_endpoint: 'https://auth.example.test/application/o/token/',
      });
    }
    if (url.endsWith('/o/device/')) {
      expect(body).toContain('client_id=utka-cli');
      return json({
        device_code: 'device-code-1',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://auth.example.test/device',
        verification_uri_complete: 'https://auth.example.test/device?code=ABCD-EFGH',
        expires_in: 600,
        interval: 1,
      });
    }
    if (url.endsWith('/o/token/')) {
      polls += 1;
      if (polls === 1) return json({ error: 'authorization_pending' });
      return json({ access_token: 'short-lived-access-token', token_type: 'Bearer', expires_in: 300 });
    }
    if (url.endsWith('/api/v1/devices/enroll')) {
      const auth = new Headers(init?.headers as HeadersInit).get('authorization');
      expect(auth).toBe('Bearer short-lived-access-token');
      const parsed = JSON.parse(body);
      expect([undefined, 'edge-01']).toContain(parsed.label);
      return json({
        subscription_id: 'sub-1',
        token: 'river-cancel-zebra-hazard-ocean-timber',
        url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-timber',
      }, 201);
    }
    if (overrides[url]) return overrides[url]();
    throw new Error(`unexpected request: ${url}`);
  });
}

function json(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

describe('device authorization enrollment', () => {
  it('enrolls after the user approves the code', async () => {
    const fetchImpl = fakeFetch();
    const lines: string[] = [];

    const result = await enrollDevice({
      apiBase: 'https://dash.test.nada.mu',
      label: 'edge-01',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: async () => {},
      log: (line) => lines.push(line),
    });

    expect(result.url).toBe('https://nada.mu/river-cancel-zebra-hazard-ocean-timber');
    expect(result.subscriptionId).toBe('sub-1');
    // The operator is told the code and the URL to confirm it.
    expect(lines.join('\n')).toContain('ABCD-EFGH');
    expect(lines.join('\n')).toContain('https://auth.example.test/device');
  });

  it('never returns the access token to the caller', async () => {
    const result = await enrollDevice({
      apiBase: 'https://dash.test.nada.mu',
      fetchImpl: fakeFetch() as unknown as typeof fetch,
      sleep: async () => {},
      log: () => {},
    });

    expect(JSON.stringify(result)).not.toContain('short-lived-access-token');
  });

  it('explains a panel without device enrollment', async () => {
    const fetchImpl = vi.fn(async () => json({ error: 'not found' }, 404));
    await expect(
      enrollDevice({ apiBase: 'https://old.example', fetchImpl: fetchImpl as unknown as typeof fetch, log: () => {} })
    ).rejects.toThrow(/does not expose device enrollment/);
  });

  it('reports a provider without the device grant', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/info')) {
        return json({ issuer: 'https://auth.example.test/app', client_id: 'utka-cli', scopes: 'openid' });
      }
      return json({ token_endpoint: 'https://auth.example.test/token' });
    });

    await expect(
      enrollDevice({ apiBase: 'https://dash.example', fetchImpl: fetchImpl as unknown as typeof fetch, log: () => {} })
    ).rejects.toThrow(/does not support the device authorization grant/);
  });

  it('fails when approval never happens', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/info')) return json({ issuer: 'https://auth.example.test/app', client_id: 'utka-cli', scopes: 'openid' });
      if (url.includes('openid-configuration')) {
        return json({ device_authorization_endpoint: 'https://auth.example.test/device', token_endpoint: 'https://auth.example.test/token' });
      }
      if (url.endsWith('/device')) {
        return json({ device_code: 'd', user_code: 'U', verification_uri: 'https://auth.example.test/v', expires_in: 1, interval: 1 });
      }
      return json({ error: 'authorization_pending' });
    });

    await expect(
      enrollDevice({
        apiBase: 'https://dash.example',
        fetchImpl: fetchImpl as unknown as typeof fetch,
        sleep: async () => {},
        log: () => {},
        timeoutMs: 0,
      })
    ).rejects.toThrow(/Timed out/);
  });
});
