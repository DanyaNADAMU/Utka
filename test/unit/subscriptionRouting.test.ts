import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Routing between the legacy delivery path and the device path is the safety
 * boundary of the whole feature: a legacy row must never execute a new check,
 * and an ACTIVE row must never fall back to the legacy path. These tests pin
 * that boundary.
 */

const findFirst = vi.fn();
const findUnique = vi.fn();

vi.mock('@/lib/db', () => ({
  default: {
    subscription: {
      findFirst: (...args: unknown[]) => findFirst(...args),
      findUnique: (...args: unknown[]) => findUnique(...args),
    },
    setting: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    node: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

const legacyPath = vi.fn().mockResolvedValue({
  status: 200,
  headers: { 'Content-Type': 'text/plain' },
  body: 'legacy',
});

vi.mock('@/lib/legacySubscriptionPath', () => ({
  legacySubscriptionPath: (...args: unknown[]) => legacyPath(...args),
}));

const devicePath = vi.fn().mockResolvedValue({
  status: 200,
  headers: { 'Content-Type': 'text/plain' },
  body: 'device',
});

vi.mock('@/lib/deviceSubscriptionPath', () => ({
  deviceSubscriptionPath: (...args: unknown[]) => devicePath(...args),
}));

import { processSubscription } from '@/lib/subscriptionHandler';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sub-1',
    token: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
    tokenKey: null,
    state: 'LEGACY',
    name: 'iPhone',
    createdAt: new Date(),
    lastFetched: null,
    user: { role: 'USER', name: 'danya', email: 'd@example.test' },
    inbounds: [],
    ...overrides,
  };
}

const baseOptions = {
  url: 'https://nada.mu/f47ac10b-58cc-4372-a567-0e02b2c3d479',
  slug: ['f47ac10b-58cc-4372-a567-0e02b2c3d479'],
  headers: { 'user-agent': 'Hiddify/2.5.7' },
  clientIp: '203.0.113.7',
};

beforeEach(() => {
  findFirst.mockReset();
  findUnique.mockReset();
  legacyPath.mockClear();
  devicePath.mockClear();
});

describe('processSubscription routing', () => {
  it('serves a LEGACY row through the untouched legacy path', async () => {
    findUnique.mockResolvedValue(row());

    const result = await processSubscription(baseOptions);

    expect(result.body).toBe('legacy');
    expect(legacyPath).toHaveBeenCalledTimes(1);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('never consults the normalised key for a UUID-shaped token', async () => {
    findUnique.mockResolvedValue(row());

    await processSubscription(baseOptions);

    // A hex string could form a legitimate letter-only key by accident; the
    // shape check is what makes the guarantee exact.
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('resolves a word token by its normalised key', async () => {
    findFirst.mockResolvedValue(row({ state: 'REVOKED', token: 'river-cancel-zebra-hazard-ocean-timber' }));

    const result = await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/River Cancel Zebra Hazard Ocean Timber',
      slug: ['River Cancel Zebra Hazard Ocean Timber'],
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenKey: { in: ['rivercancelzebrahazardoceantimber'] } },
      })
    );
    expect(result.status).toBe(404);
  });

  it('returns 404 for a REVOKED row without leaking that it exists', async () => {
    findFirst.mockResolvedValue(row({ state: 'REVOKED' }));

    const result = await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-timber',
      slug: ['river-cancel-zebra-hazard-ocean-timber'],
    });

    expect(result.status).toBe(404);
    expect(result.body).toBe(JSON.stringify({ error: 'Not found' }));
    expect(legacyPath).not.toHaveBeenCalled();
  });

  it('answers 403 for a SUSPENDED row so the owner learns why', async () => {
    findFirst.mockResolvedValue(row({ state: 'SUSPENDED' }));

    const result = await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-timber',
      slug: ['river-cancel-zebra-hazard-ocean-timber'],
    });

    expect(result.status).toBe(403);
    expect(legacyPath).not.toHaveBeenCalled();
  });

  it('serves an ACTIVE row through the device path', async () => {
    findFirst.mockResolvedValue(row({ state: 'ACTIVE' }));

    const result = await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-timber',
      slug: ['river-cancel-zebra-hazard-ocean-timber'],
    });

    expect(result.body).toBe('device');
    expect(devicePath).toHaveBeenCalledTimes(1);
    expect(legacyPath).not.toHaveBeenCalled();
  });

  it('never serves an ACTIVE row through the legacy path', async () => {
    findFirst.mockResolvedValue(row({ state: 'ACTIVE' }));

    await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-timber',
      slug: ['river-cancel-zebra-hazard-ocean-timber'],
    });

    expect(legacyPath).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown token', async () => {
    findFirst.mockResolvedValue(null);
    findUnique.mockResolvedValue(null);

    const result = await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-nope',
      slug: ['river-cancel-zebra-hazard-ocean-nope'],
    });

    expect(result.status).toBe(404);
  });

  it('keeps the legacy route aliases working', async () => {
    findUnique.mockResolvedValue(row());

    for (const slug of [
      ['s', 'f47ac10b-58cc-4372-a567-0e02b2c3d479'],
      ['sub', 'f47ac10b-58cc-4372-a567-0e02b2c3d479'],
      ['api', 'sub', 'f47ac10b-58cc-4372-a567-0e02b2c3d479'],
    ]) {
      legacyPath.mockClear();
      await processSubscription({ ...baseOptions, slug, url: `https://nada.mu/${slug.join('/')}` });
      expect(legacyPath).toHaveBeenCalledTimes(1);
    }
  });

  it('strips a .yaml suffix before lookup', async () => {
    findUnique.mockResolvedValue(row());

    await processSubscription({
      ...baseOptions,
      url: 'https://nada.mu/f47ac10b-58cc-4372-a567-0e02b2c3d479.yaml',
      slug: ['f47ac10b-58cc-4372-a567-0e02b2c3d479.yaml'],
    });

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { token: 'f47ac10b-58cc-4372-a567-0e02b2c3d479' } })
    );
  });

  it('never writes the token into the debug log', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    findUnique.mockResolvedValue(row());

    await processSubscription(baseOptions);

    const lines = log.mock.calls.map((args) => args.join(' '));
    expect(lines.some((line) => line.includes('f47ac10b'))).toBe(false);
    expect(lines.some((line) => line.includes('[DEBUG ROUTE]'))).toBe(true);
    log.mockRestore();
  });
});
