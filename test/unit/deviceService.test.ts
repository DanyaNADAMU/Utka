import { describe, it, expect, vi, beforeEach } from 'vitest';

// `vi.mock` is hoisted above plain declarations, so shared state has to be
// created inside `vi.hoisted` or it is not initialised when the factory runs.
const { settings, db, addVlessUser, removeVlessUser } = vi.hoisted(() => ({
  settings: { DEVICE_MODEL_ENABLED: 'true', MAX_DEVICES_PER_USER: '2' },
  db: {
    user: { findUnique: vi.fn() },
    node: { findMany: vi.fn(), findUnique: vi.fn() },
    subscription: {
      count: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    subscriptionInbound: { create: vi.fn(), findMany: vi.fn() },
    uuidHistory: { create: vi.fn() },
    expiringUuid: { findMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
  },
  addVlessUser: vi.fn(),
  removeVlessUser: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/xray', () => ({
  addVlessUser: (...args: unknown[]) => addVlessUser(...args),
  removeVlessUser: (...args: unknown[]) => removeVlessUser(...args),
}));
vi.mock('@/lib/settings', () => ({ getSettings: async () => settings }));
vi.mock('@/lib/webhook', () => ({ sendSubscriptionWebhook: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/tokenCache', () => ({
  refreshTokenCache: vi.fn().mockResolvedValue(undefined),
  notifyTokenCacheRefresh: vi.fn().mockResolvedValue(undefined),
}));

import { createDevice, revokeDevice, resumeDevice, suspendDevice } from '@/lib/deviceService';
import { isCanonicalSubToken } from '@/lib/subToken';

const user = { id: 'user-1', role: 'USER', email: 'd@example.test', name: 'Danya' };
const masterNode = {
  id: 'node-1',
  name: 'Master',
  address: '203.0.113.10',
  apiHost: 'unix:///run/xray.sock',
  isMaster: true,
  isActive: true,
  adminUuid: 'admin-uuid',
  inboundSettings: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  settings.DEVICE_MODEL_ENABLED = 'true';
  settings.MAX_DEVICES_PER_USER = '2';
  addVlessUser.mockReset();
  addVlessUser.mockResolvedValue(true);
  removeVlessUser.mockReset();
  removeVlessUser.mockResolvedValue(true);

  db.user.findUnique.mockResolvedValue(user);
  db.node.findMany.mockResolvedValue([masterNode]);
  db.subscription.count.mockResolvedValue(0);
  db.subscription.create.mockImplementation(async ({ data }: any) => ({
    id: 'sub-1',
    ...data,
  }));
  db.subscription.findUnique.mockResolvedValue({ id: 'sub-1', userId: 'user-1', state: 'ACTIVE' });
  db.subscription.update.mockResolvedValue({});
  db.subscriptionInbound.create.mockResolvedValue({});
  db.subscriptionInbound.findMany.mockResolvedValue([]);
  db.expiringUuid.findMany.mockResolvedValue([]);
  db.expiringUuid.deleteMany.mockResolvedValue({ count: 0 });
  db.uuidHistory.create.mockResolvedValue({});
});

describe('createDevice', () => {
  it('refuses while the device model is disabled', async () => {
    settings.DEVICE_MODEL_ENABLED = 'false';
    const result = await createDevice({ userId: 'user-1' });
    expect(result).toMatchObject({ ok: false, error: 'DEVICE_MODEL_DISABLED' });
    expect(db.subscription.create).not.toHaveBeenCalled();
  });

  it('enforces the per-user device limit', async () => {
    db.subscription.count.mockResolvedValue(2);
    const result = await createDevice({ userId: 'user-1' });
    expect(result).toMatchObject({ ok: false, error: 'DEVICE_LIMIT_REACHED' });
  });

  it('issues a six-word token and stores its lookup key', async () => {
    const result = await createDevice({ userId: 'user-1', label: 'iPhone' });

    expect(result.ok).toBe(true);
    expect(isCanonicalSubToken(result.token ?? '')).toBe(true);

    const data = db.subscription.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ state: 'ACTIVE', createdVia: 'WEB', deviceLabel: 'iPhone' });
    expect(data.tokenKey).toMatch(/^[a-z]+$/);
  });

  it('gives a regular user the default client inbounds on the master node', async () => {
    await createDevice({ userId: 'user-1' });

    expect(db.node.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      include: { nodeInbounds: true },
    });
    const tags = db.subscriptionInbound.create.mock.calls.map((call) => call[0].data.inboundTag);
    expect(tags).toEqual(['vless-frankfurt', 'vless-in']);
    expect(addVlessUser).toHaveBeenCalledTimes(2);
  });

  it('assigns autoEligible non-debug NodeInbounds across active nodes in strict mode', async () => {
    db.node.findMany.mockResolvedValue([
      {
        ...masterNode,
        nodeInbounds: [
          { id: 'ni-relay', inboundTag: 'vless-frankfurt', autoEligible: true, isDebug: false },
          { id: 'ni-dbg', inboundTag: 'vless-debug', autoEligible: true, isDebug: true },
        ],
      },
      {
        id: 'node-ice',
        name: 'Ice',
        address: 'ice.nada.mu',
        port: 443,
        apiHost: 'static',
        adminUuid: 'static-ice-uuid',
        isMaster: false,
        isActive: true,
        inboundSettings: null,
        nodeInbounds: [
          { id: 'ni-ice-direct', inboundTag: 'vless-ws-direct', autoEligible: true, isDebug: false },
          { id: 'ni-ice-hidden', inboundTag: 'vless-ws-warp', autoEligible: false, isDebug: false },
        ],
      },
    ]);

    const result = await createDevice({ userId: 'user-1', role: 'USER' });
    expect(result.ok).toBe(true);
    const created = db.subscriptionInbound.create.mock.calls.map((call) => ({
      nodeId: call[0].data.nodeId,
      tag: call[0].data.inboundTag,
      nodeInboundId: call[0].data.nodeInboundId,
    }));
    expect(created).toEqual([
      { nodeId: 'node-1', tag: 'vless-frankfurt', nodeInboundId: 'ni-relay' },
      { nodeId: 'node-ice', tag: 'vless-ws-direct', nodeInboundId: 'ni-ice-direct' },
    ]);
  });

  it('assigns unique placeholder xrayUuid rows across multiple static inbounds', async () => {
    db.node.findMany.mockResolvedValue([
      {
        id: 'node-ice',
        name: 'Ice',
        address: 'ice.nada.mu',
        port: 443,
        apiHost: 'static',
        adminUuid: 'shared-static-uuid',
        isMaster: false,
        isActive: true,
        inboundSettings: null,
        nodeInbounds: [
          { id: 'ni-ice-direct', inboundTag: 'vless-ws-direct', autoEligible: true, isDebug: false },
          { id: 'ni-ice-warp', inboundTag: 'vless-ws-warp', autoEligible: true, isDebug: false },
        ],
      },
    ]);

    const result = await createDevice({ userId: 'user-1', role: 'USER' });
    expect(result.ok).toBe(true);
    const uuids = db.subscriptionInbound.create.mock.calls.map((call) => call[0].data.xrayUuid);
    expect(uuids).toHaveLength(2);
    expect(new Set(uuids).size).toBe(2);
    expect(uuids).not.toContain('shared-static-uuid');
    expect(addVlessUser).not.toHaveBeenCalled();
  });

  it('does not push a static node into Xray', async () => {
    db.node.findMany.mockResolvedValue([{ ...masterNode, apiHost: 'static' }]);
    await createDevice({ userId: 'user-1' });
    expect(addVlessUser).not.toHaveBeenCalled();
  });

  it('still issues the device when the node rejects the user', async () => {
      addVlessUser.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('node offline'));
    const result = await createDevice({ userId: 'user-1' });
    expect(result.ok).toBe(true);
  });
});

describe('revokeDevice', () => {
  it('removes every UUID, including pending rotations, and marks the row', async () => {
    db.subscriptionInbound.findMany.mockResolvedValue([
      { id: 'i1', inboundTag: 'vless-in', xrayUuid: 'uuid-1', node: masterNode },
    ]);
    db.expiringUuid.findMany.mockResolvedValue([
      { id: 'e1', inboundTag: 'vless-in', xrayUuid: 'uuid-old', xrayEmail: 'sub-1_vless-in_uuid-old', nodeId: 'node-1' },
    ]);
    db.node.findUnique.mockResolvedValue(masterNode);

    const result = await revokeDevice('sub-1');

    expect(result.ok).toBe(true);
    expect(removeVlessUser).toHaveBeenCalledTimes(2);
    expect(db.expiringUuid.deleteMany).toHaveBeenCalledWith({ where: { subscriptionId: 'sub-1' } });
    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({ state: 'REVOKED' }),
    });
  });
});

describe('suspend and resume', () => {
  it('suspends without writing a future expiry', async () => {
    await suspendDevice('sub-1');
    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: { state: 'SUSPENDED' },
    });
    expect(db.expiringUuid.create).not.toHaveBeenCalled();
  });

  it('resumes by restoring the same client credentials', async () => {
    db.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      userId: 'user-1',
      state: 'SUSPENDED',
      inbounds: [{ id: 'i1', inboundTag: 'vless-in', xrayUuid: 'uuid-1', node: masterNode }],
    });

    const result = await resumeDevice('sub-1');

    expect(result.ok).toBe(true);
    expect(addVlessUser).toHaveBeenCalledWith(
      masterNode.apiHost,
      'vless-in',
      'sub-1_vless-in_uuid-1',
      'uuid-1'
    );
    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({ state: 'ACTIVE', revokedAt: null }),
    });
  });

  it('adopts the pending client identity on resume', async () => {
    db.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      userId: 'user-1',
      state: 'SUSPENDED',
      pendingUaFamily: 'clash',
      pendingUaPlatform: 'windows',
      pendingUaRawHash: 'abcd',
      inbounds: [],
    });

    await resumeDevice('sub-1');

    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({
        state: 'ACTIVE',
        uaFamily: 'clash',
        uaPlatform: 'windows',
        pendingReason: null,
        pendingUaFamily: null,
      }),
    });
  });

  it('never resurrects a revoked device', async () => {
    db.subscription.findUnique.mockResolvedValue({ id: 'sub-1', state: 'REVOKED', inbounds: [] });
    const result = await resumeDevice('sub-1');
    expect(result).toMatchObject({ ok: false, error: 'REVOKED' });
    expect(addVlessUser).not.toHaveBeenCalled();
  });
});
