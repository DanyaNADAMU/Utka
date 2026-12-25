import { describe, it, expect, vi, beforeEach } from 'vitest';

const { settings, db, revokeDevice } = vi.hoisted(() => ({
  settings: { AUTHENTIK_SYNC_ENABLED: 'true' },
  db: {
    subscription: { findMany: vi.fn() },
  },
  revokeDevice: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/settings', () => ({ getSettings: async () => settings }));
vi.mock('@/lib/deviceService', () => ({
  revokeDevice: (...args: unknown[]) => revokeDevice(...args),
}));

import { syncAuthentikUsers } from '@/lib/authentikSync';

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function fetchStub(users: unknown[], groups: unknown[] = []) {
  return vi.fn(async (url: string) => {
    if (url.includes('/core/users/')) return jsonResponse({ results: users, pagination: { next: null } });
    if (url.includes('/core/groups/')) return jsonResponse({ results: groups, pagination: { next: null } });
    return jsonResponse({}, 404);
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.clearAllMocks();
  settings.AUTHENTIK_SYNC_ENABLED = 'true';
  process.env.AUTHENTIK_URL = 'https://auth.example.test';
  process.env.AUTHENTIK_API_TOKEN = 'test-token';
  db.subscription.findMany.mockResolvedValue([]);
  revokeDevice.mockResolvedValue({ ok: true });
});

describe('Authentik deactivation sweep', () => {
  it('does nothing while disabled', async () => {
    settings.AUTHENTIK_SYNC_ENABLED = 'false';
    const summary = await syncAuthentikUsers({ fetchImpl: fetchStub([]) });
    expect(summary.skipped).toBe(true);
    expect(db.subscription.findMany).not.toHaveBeenCalled();
  });

  it('does nothing without an API token', async () => {
    delete process.env.AUTHENTIK_API_TOKEN;
    const summary = await syncAuthentikUsers({ fetchImpl: fetchStub([]) });
    expect(summary).toMatchObject({ skipped: true, reason: 'AUTHENTIK_NOT_CONFIGURED' });
  });

  it('revokes devices of deactivated accounts by email', async () => {
    db.subscription.findMany.mockResolvedValue([
      { id: 'sub-gone', state: 'ACTIVE', user: { email: 'Gone@Example.test' } },
      { id: 'sub-live', state: 'ACTIVE', user: { email: 'live@example.test' } },
    ]);

    const summary = await syncAuthentikUsers({
      fetchImpl: fetchStub([
        { pk: 1, email: 'gone@example.test', is_active: false },
        { pk: 2, email: 'live@example.test', is_active: true },
      ]),
    });

    expect(summary.revoked).toBe(1);
    expect(revokeDevice).toHaveBeenCalledWith('sub-gone');
    expect(revokeDevice).not.toHaveBeenCalledWith('sub-live');
  });

  it('revokes members of the Guests group even when their account is active', async () => {
    db.subscription.findMany.mockResolvedValue([{ id: 'sub-guest', state: 'ACTIVE', user: { email: 'g@example.test' } }]);

    const summary = await syncAuthentikUsers({
      fetchImpl: fetchStub(
        [{ pk: 3, email: 'g@example.test', is_active: true, groups: [7] }],
        [{ pk: 7, name: 'Guests' }]
      ),
    });

    expect(summary.revoked).toBe(1);
    expect(revokeDevice).toHaveBeenCalledWith('sub-guest');
  });

  it('never revokes when the provider cannot be reached', async () => {
    db.subscription.findMany.mockResolvedValue([{ id: 'sub-1', state: 'ACTIVE', user: { email: 'a@example.test' } }]);
    const failing = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const summary = await syncAuthentikUsers({ fetchImpl: failing });

    expect(summary).toMatchObject({ revoked: 0, reason: 'FETCH_FAILED' });
    expect(revokeDevice).not.toHaveBeenCalled();
  });

  it('skips devices whose user has no email', async () => {
    db.subscription.findMany.mockResolvedValue([{ id: 'sub-1', state: 'ACTIVE', user: { email: null } }]);

    const summary = await syncAuthentikUsers({
      fetchImpl: fetchStub([{ pk: 1, email: 'x@example.test', is_active: false }]),
    });

    expect(summary.revoked).toBe(0);
  });
});
