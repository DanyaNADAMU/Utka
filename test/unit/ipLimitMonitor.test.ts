import { describe, it, expect, vi, beforeEach } from 'vitest';

const { settings, db, queryUsersStats, suspendDevice, sendWebhook, sessions } = vi.hoisted(() => ({
  settings: { MAX_CONCURRENT_IPS: '1' },
  db: {
    node: { findMany: vi.fn() },
    subscription: { findMany: vi.fn(), update: vi.fn() },
  },
  queryUsersStats: vi.fn(),
  suspendDevice: vi.fn(),
  sendWebhook: vi.fn(),
  sessions: { current: null as null | { verdict: string; distinct: number } },
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/settings', () => ({ getSettings: async () => settings }));
vi.mock('@/lib/xray', () => ({
  queryUsersStats: (...args: unknown[]) => queryUsersStats(...args),
}));
vi.mock('@/lib/deviceService', () => ({
  suspendDevice: (...args: unknown[]) => suspendDevice(...args),
}));
vi.mock('@/lib/webhook', () => ({
  sendSubscriptionWebhook: (...args: unknown[]) => sendWebhook(...args),
}));
vi.mock('@/lib/deviceSessions', () => ({
  observeDeviceIps: vi.fn(() => sessions.current ?? { verdict: 'ok', distinct: 1 }),
}));

import { runIpLimitSweep } from '@/lib/ipLimitMonitor';

const node = { id: 'n1', name: 'Master', apiHost: 'unix:///run/xray.sock', isActive: true };
const device = {
  id: '11111111-1111-1111-1111-111111111111',
  state: 'ACTIVE',
  pendingReason: null,
  pendingAt: null,
  user: { email: 'd@example.test', name: 'Danya' },
};

beforeEach(() => {
  vi.clearAllMocks();
  settings.MAX_CONCURRENT_IPS = '1';
  sessions.current = null;
  db.node.findMany.mockResolvedValue([node]);
  db.subscription.update.mockResolvedValue({});
  suspendDevice.mockResolvedValue({ ok: true });
  sendWebhook.mockResolvedValue(undefined);
  db.subscription.findMany.mockResolvedValue([device]);
  queryUsersStats.mockResolvedValue([
    { email: `${device.id}_vless-in_uuid`, ips: [{ ip: '198.51.100.1', lastSeen: 1 }] },
  ]);
});

describe('IP limit sweep', () => {
  it('does nothing while the limit is disabled', async () => {
    settings.MAX_CONCURRENT_IPS = '0';
    const summary = await runIpLimitSweep();
    expect(summary.skipped).toBe(true);
    expect(queryUsersStats).not.toHaveBeenCalled();
  });

  it('notifies once when the excess starts, without suspending', async () => {
    sessions.current = { verdict: 'notify', distinct: 3 };
    const summary = await runIpLimitSweep();

    expect(summary).toMatchObject({ notified: 1, suspended: 0 });
    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: device.id },
      data: expect.objectContaining({ pendingReason: 'IP_LIMIT' }),
    });
    expect(sendWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'device.pending', subscription: expect.objectContaining({ reason: 'IP_LIMIT' }) })
    );
    expect(suspendDevice).not.toHaveBeenCalled();
  });

  it('does not re-notify a device that already shows the card', async () => {
    sessions.current = { verdict: 'notify', distinct: 3 };
    db.subscription.findMany.mockResolvedValue([{ ...device, pendingReason: 'IP_LIMIT' }]);

    const summary = await runIpLimitSweep();
    expect(summary.notified).toBe(0);
    expect(sendWebhook).not.toHaveBeenCalled();
  });

  it('suspends only after the grace period verdict', async () => {
    sessions.current = { verdict: 'suspend', distinct: 4 };
    const summary = await runIpLimitSweep();

    expect(summary.suspended).toBe(1);
    expect(suspendDevice).toHaveBeenCalledWith(device.id);
  });

  it('clears a stale card when the device is back within the limit', async () => {
    sessions.current = { verdict: 'ok', distinct: 1 };
    db.subscription.findMany.mockResolvedValue([{ ...device, pendingReason: 'IP_LIMIT' }]);

    await runIpLimitSweep();

    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: device.id },
      data: { pendingReason: null, pendingAt: null },
    });
  });

  it('ignores addresses reported by a node that did not answer', async () => {
    queryUsersStats.mockResolvedValue(null);
    const summary = await runIpLimitSweep();
    expect(summary).toMatchObject({ examined: 0, suspended: 0 });
    expect(db.subscription.update).not.toHaveBeenCalled();
  });

  it('never considers revoked, suspended or legacy rows', async () => {
    db.subscription.findMany.mockResolvedValue([]);
    await runIpLimitSweep();
    expect(db.subscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ state: 'ACTIVE' }) })
    );
  });

  it('skips nodes without a reachable API host', async () => {
    db.node.findMany.mockResolvedValue([{ ...node, apiHost: 'static' }]);
    const summary = await runIpLimitSweep();
    expect(summary).toMatchObject({ skipped: true, reason: 'NO_REACHABLE_NODE' });
  });
});
