import { describe, it, expect, vi, beforeEach } from 'vitest';

const findMany = vi.fn();

vi.mock('@/lib/db', () => ({
  default: {
    subscription: {
      findMany: (...args: unknown[]) => findMany(...args),
    },
  },
}));

import {
  __resetTokenCacheForTests,
  isKnownToken,
  isTokenCacheWarm,
  refreshTokenCache,
  syncTokenCache,
} from '@/lib/tokenCache';

beforeEach(() => {
  __resetTokenCacheForTests();
  findMany.mockReset();
});

describe('token cache', () => {
  it('starts cold', () => {
    expect(isTokenCacheWarm()).toBe(false);
    expect(isKnownToken('anything')).toBe(false);
  });

  it('warms from the database and reports known keys', async () => {
    const updatedAt = new Date('2026-12-01T00:00:00Z');
    findMany.mockResolvedValue([{ tokenKey: 'rivercancel', updatedAt }]);

    await refreshTokenCache();

    expect(isTokenCacheWarm()).toBe(true);
    expect(isKnownToken('rivercancel')).toBe(true);
    expect(isKnownToken('other')).toBe(false);
  });

  it('reloads on incremental sync when a row changed', async () => {
    findMany
      .mockResolvedValueOnce([{ tokenKey: 'first', updatedAt: new Date('2026-12-01T00:00:00Z') }])
      .mockResolvedValueOnce([{ tokenKey: 'second', updatedAt: new Date('2026-12-02T00:00:00Z') }])
      .mockResolvedValueOnce([{ tokenKey: 'second', updatedAt: new Date('2026-12-02T00:00:00Z') }]);

    await refreshTokenCache();
    await syncTokenCache();

    expect(isKnownToken('second')).toBe(true);
    // Revocation keeps the row, so the key remains "known"; the state decides.
    expect(isKnownToken('first')).toBe(false);
  });

  it('does nothing when no row changed', async () => {
    findMany.mockResolvedValueOnce([{ tokenKey: 'first', updatedAt: new Date('2026-12-01T00:00:00Z') }]);
    await refreshTokenCache();
    findMany.mockResolvedValueOnce([]);

    await syncTokenCache();

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(isKnownToken('first')).toBe(true);
  });

  it('warms itself on first incremental sync', async () => {
    findMany.mockResolvedValue([{ tokenKey: 'first', updatedAt: new Date() }]);
    await syncTokenCache();
    expect(isTokenCacheWarm()).toBe(true);
  });

  it('survives a database failure without claiming an empty cache', async () => {
    findMany.mockRejectedValueOnce(new Error('connection refused'));

    await expect(refreshTokenCache()).resolves.toBeUndefined();
    expect(isTokenCacheWarm()).toBe(false);
  });
});
