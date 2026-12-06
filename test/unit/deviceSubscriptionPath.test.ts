import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, addVlessUser, buildClientLink } = vi.hoisted(() => ({
  db: {
    trafficLog: { aggregate: vi.fn() },
    expiringUuid: { create: vi.fn() },
    uuidHistory: { create: vi.fn() },
    subscriptionInbound: { update: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    subscription: { update: vi.fn(), findMany: vi.fn() },
    node: { findMany: vi.fn() },
  },
  addVlessUser: vi.fn(),
  buildClientLink: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ default: db }));
const { suspendDevice, sendWebhook } = vi.hoisted(() => ({
  suspendDevice: vi.fn().mockResolvedValue({ ok: true }),
  sendWebhook: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/deviceService', () => ({
  suspendDevice: (...args: unknown[]) => suspendDevice(...args),
}));
vi.mock('@/lib/webhook', () => ({
  sendSubscriptionWebhook: (...args: unknown[]) => sendWebhook(...args),
}));

vi.mock('@/lib/xray', () => ({
  addVlessUser: (...args: unknown[]) => addVlessUser(...args),
  buildClientLink: (...args: unknown[]) => buildClientLink(...args),
  getClientInboundTags: vi.fn().mockResolvedValue([]),
  getXrayInboundTags: vi.fn().mockResolvedValue([]),
}));

import { deviceSubscriptionPath } from '@/lib/deviceSubscriptionPath';
import { takeRawPayload, __resetRawPayloadCacheForTests } from '@/lib/rawPayloadCache';
import type { SubscriptionContext } from '@/lib/subscriptionTypes';

const node = {
  id: 'node-1',
  name: 'Master',
  address: '203.0.113.10',
  port: 443,
  apiHost: 'unix:///run/xray.sock',
  isActive: true,
  realityServerName: 'sni.example',
  realityPubKey: 'pub',
  realityShortId: 'sid',
  inboundSettings: null,
};

function context(overrides: Partial<SubscriptionContext> = {}): SubscriptionContext {
  return {
    url: 'https://nada.mu/river-cancel-zebra-hazard-ocean-timber',
    slug: ['river-cancel-zebra-hazard-ocean-timber'],
    headers: { 'user-agent': 'Hiddify/2.5.7', accept: '*/*' },
    clientIp: '198.51.100.7',
    settings: { OLD_UUID_EXPIRE_MINUTES: '60', SUB_PATH: '/[token]', UA_PIN_MODE: 'alert' },
    sub: {
      id: 'sub-1',
      token: 'river-cancel-zebra-hazard-ocean-timber',
      tokenKey: 'rivercancelzebrahazardoceantimber',
      state: 'ACTIVE',
      name: 'iPhone',
      createdAt: new Date('2026-12-01T00:00:00Z'),
      lastFetched: null,
      user: { role: 'USER', name: 'Danya', email: 'd@example.test' },
      inbounds: [
        {
          id: 'i1',
          inboundTag: 'vless-in',
          nodeId: 'node-1',
          xrayUuid: 'old-uuid',
          node,
        },
      ],
    } as never,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  __resetRawPayloadCacheForTests();
  db.expiringUuid.create.mockResolvedValue({});
  db.uuidHistory.create.mockResolvedValue({});
  db.subscriptionInbound.update.mockResolvedValue({});
  db.subscription.update.mockResolvedValue({});
  db.trafficLog.aggregate.mockResolvedValue({ _sum: { up: BigInt(10), down: BigInt(20) } });
  addVlessUser.mockResolvedValue(true);
  buildClientLink.mockResolvedValue('vless://example');
});

describe('device delivery path', () => {
  it('rotates the UUID once and serves the new one', async () => {
    const result = await deviceSubscriptionPath(context({ url: 'https://nada.mu/token?raw=true' }));

    expect(result.status).toBe(200);
    expect(db.expiringUuid.create).toHaveBeenCalledTimes(1);
    expect(db.subscriptionInbound.update).toHaveBeenCalledTimes(1);
    expect(addVlessUser).toHaveBeenCalledTimes(1);

    const newUuid = db.subscriptionInbound.update.mock.calls[0][0].data.xrayUuid;
    expect(addVlessUser).toHaveBeenCalledWith(node.apiHost, 'vless-in', `sub-1_vless-in_${newUuid}`, newUuid);

    const decoded = Buffer.from(result.body, 'base64').toString('utf8');
    expect(buildClientLink).toHaveBeenCalledWith(
      'vless-in',
      newUuid,
      'iPhone - Master',
      node.address,
      node.port,
      expect.anything(),
      undefined
    );
    expect(decoded).toBe('vless://example');
  });

  it('never mutates the subscription topology on a fetch', async () => {
    await deviceSubscriptionPath(context({ url: 'https://nada.mu/token?raw=true' }));
    expect(db.subscriptionInbound.create).not.toHaveBeenCalled();
    expect(db.subscriptionInbound.deleteMany).not.toHaveBeenCalled();
    expect(db.node.findMany).not.toHaveBeenCalled();
  });

  it('records the real client address and fetch time', async () => {
    await deviceSubscriptionPath(context({ url: 'https://nada.mu/token?raw=true' }));
    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({ lastSeenIp: '198.51.100.7', lastSeenAt: expect.any(Date) }),
    });
  });

  it('hands Clash conversion a pre-rendered payload instead of re-entering', async () => {
    let handedOff: string | null = null;
    const fetchMock = vi.fn(async (url: string) => {
      handedOff = takeRawPayload(new URL(url).searchParams.get('url')!.split('/').pop()!);
      return {
        ok: true,
        status: 200,
        headers: new Map([['content-type', 'text/yaml']]),
        text: async () => 'proxies: []',
      } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await deviceSubscriptionPath(
      context({ url: 'https://nada.mu/token.yaml', headers: { 'user-agent': 'ClashMeta/1.18', accept: '*/*' } })
    );

    expect(result.status).toBe(200);
    expect(result.body).toBe('proxies: []');
    // The converter received a payload, and the request caused exactly one rotation.
    expect(handedOff).toBe(Buffer.from('vless://example').toString('base64'));
    expect(db.expiringUuid.create).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it('falls back to the raw payload when the converter fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502 })) as unknown as typeof fetch);

    const result = await deviceSubscriptionPath(
      context({ url: 'https://nada.mu/token.yaml', headers: { 'user-agent': 'ClashMeta/1.18', accept: '*/*' } })
    );

    expect(result.status).toBe(200);
    expect(Buffer.from(result.body, 'base64').toString('utf8')).toBe('vless://example');
    vi.unstubAllGlobals();
  });

  it('renders the browser page without rotating anything', async () => {
    const result = await deviceSubscriptionPath(
      context({ headers: { 'user-agent': 'Mozilla/5.0', accept: 'text/html' } })
    );

    expect(result.status).toBe(200);
    expect(result.headers['Content-Type']).toContain('text/html');
    expect(db.expiringUuid.create).not.toHaveBeenCalled();
    expect(db.subscriptionInbound.update).not.toHaveBeenCalled();
  });

  it('does not rotate credentials held on static nodes', async () => {
    const staticCtx = context({ url: 'https://nada.mu/token?raw=true' });
    staticCtx.sub.inbounds = [
      { id: 'i1', inboundTag: 'static-in', nodeId: 'node-2', xrayUuid: 'fixed-uuid', node: { ...node, id: 'node-2', apiHost: 'static' } },
    ] as never;

    await deviceSubscriptionPath(staticCtx);

    expect(db.expiringUuid.create).not.toHaveBeenCalled();
    expect(addVlessUser).not.toHaveBeenCalled();
  });

  it('pins the client on the first fetch', async () => {
    await deviceSubscriptionPath(
      context({ url: 'https://nada.mu/token?raw=true', headers: { 'user-agent': 'Hiddify/2.5.7 (iPhone; iOS 18.1)', accept: '*/*' } })
    );

    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({ uaFamily: 'hiddify', uaPlatform: 'ios' }),
    });
  });

  it('serves a different client but records a pending card in alert mode', async () => {
    const ctx = context({
      url: 'https://nada.mu/token?raw=true',
      headers: { 'user-agent': 'ClashMetaForWindows/v1.18.0', accept: '*/*' },
    });
    ctx.sub.uaFamily = 'hiddify';
    ctx.sub.uaPlatform = 'ios';
    ctx.settings = { ...ctx.settings, UA_PIN_MODE: 'alert' };

    const result = await deviceSubscriptionPath(ctx);

    expect(result.status).toBe(200);
    expect(suspendDevice).not.toHaveBeenCalled();
    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({ pendingReason: 'UA_MISMATCH', pendingUaFamily: 'clash' }),
    });
    expect(sendWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'device.pending' })
    );
  });

  it('pauses the device on a different client in enforce mode', async () => {
    const ctx = context({
      url: 'https://nada.mu/token?raw=true',
      headers: { 'user-agent': 'ClashMetaForWindows/v1.18.0', accept: '*/*' },
    });
    ctx.sub.uaFamily = 'hiddify';
    ctx.sub.uaPlatform = 'ios';
    ctx.settings = { ...ctx.settings, UA_PIN_MODE: 'enforce' };

    const result = await deviceSubscriptionPath(ctx);

    expect(result.status).toBe(403);
    expect(result.body).toMatch(/not issued to/i);
    // Nothing was rotated for a request that is not going to be served.
    expect(db.expiringUuid.create).not.toHaveBeenCalled();
    expect(suspendDevice).toHaveBeenCalledWith('sub-1');
  });

  it('clears a stale mismatch card when the pinned client returns', async () => {
    const ctx = context({
      url: 'https://nada.mu/token?raw=true',
      headers: { 'user-agent': 'Hiddify/2.5.7 (iPhone; iOS 18.1)', accept: '*/*' },
    });
    ctx.sub.uaFamily = 'hiddify';
    ctx.sub.uaPlatform = 'ios';
    ctx.sub.pendingReason = 'UA_MISMATCH';
    ctx.settings = { ...ctx.settings, UA_PIN_MODE: 'alert' };

    await deviceSubscriptionPath(ctx);

    expect(db.subscription.update).toHaveBeenCalledWith({
      where: { id: 'sub-1' },
      data: expect.objectContaining({ pendingReason: null }),
    });
  });
});
