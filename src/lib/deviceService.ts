import crypto from 'crypto';
import db from '@/lib/db';
import { addVlessUser, removeVlessUser } from '@/lib/xray';
import { generateSubToken, subTokenKey } from '@/lib/subToken';
import { getSettings } from '@/lib/settings';
import { sendSubscriptionWebhook } from '@/lib/webhook';
import { notifyTokenCacheRefresh, refreshTokenCache } from '@/lib/tokenCache';
import {
  ensureDeviceAwgPeers,
  restoreDeviceAwgPeers,
  withdrawDeviceAwgPeers,
} from '@/lib/awgService';

/**
 * Device lifecycle for SSO-issued subscriptions.
 *
 * A "device" here is a subscription row the user named. It is not a hardware
 * identity — a subscription fetch carries no stable device identifier — so this
 * module provides the three things that are actually possible: granular
 * revocation, attribution, and a bound on how many rows one account may hold.
 */

/** Tags a non-admin device receives on the master node (matches legacy issuance). */
export const DEFAULT_CLIENT_TAGS = ['vless-frankfurt', 'vless-in'];

export interface DeviceResult {
  ok: boolean;
  error?: string;
  subscriptionId?: string;
  token?: string;
}

function isStaticNode(node: { apiHost: string }): boolean {
  return !node.apiHost || node.apiHost === 'static' || node.apiHost === 'none';
}

async function resolveNodeTags(node: {
  id: string;
  apiHost: string;
  inboundSettings: string | null;
}, clientTags: string[]): Promise<string[]> {
  if (node.inboundSettings) {
    try {
      const parsed = JSON.parse(node.inboundSettings) as Record<string, unknown>;
      const tags = Object.keys(parsed);
      if (tags.length > 0) return tags;
    } catch {
      // fall through to the live list
    }
  }
  return clientTags;
}

async function countActiveDevices(userId: string): Promise<number> {
  return db.subscription.count({
    where: { userId, state: { in: ['ACTIVE', 'SUSPENDED'] } },
  });
}

/**
 * Creates an ACTIVE device and provisions it immediately.
 *
 * Provisioning at issuance (rather than as a side effect of the first fetch) is
 * what makes "new clients only through SSO" true: the act of creation is the
 * moment identity was proven, and every later change goes through the core's
 * reconciler.
 */
export async function createDevice(params: {
  userId: string;
  label?: string | null;
  via?: 'WEB' | 'CLI';
  role?: 'ADMIN' | 'USER';
}): Promise<DeviceResult> {
  const settings = await getSettings();
  if (settings.DEVICE_MODEL_ENABLED !== 'true') {
    return { ok: false, error: 'DEVICE_MODEL_DISABLED' };
  }

  const user = await db.user.findUnique({ where: { id: params.userId } });
  if (!user) return { ok: false, error: 'USER_NOT_FOUND' };

  const maxDevices = Number(settings.MAX_DEVICES_PER_USER) || 0;
  if (maxDevices > 0 && (await countActiveDevices(user.id)) >= maxDevices) {
    return { ok: false, error: 'DEVICE_LIMIT_REACHED' };
  }

  const activeNodes = await db.node.findMany({
    where: { isActive: true },
    include: { nodeInbounds: true },
  });
  if (activeNodes.length === 0) {
    return { ok: false, error: 'NO_ACTIVE_NODE' };
  }

  const masterNode = activeNodes.find((n) => n.isMaster) ?? activeNodes[0];
  const isAdmin = (params.role ?? user.role) === 'ADMIN';

  // Token generation retries on the (astronomically unlikely) key collision
  // rather than trusting probability.
  let token = '';
  let tokenKey = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    token = generateSubToken();
    tokenKey = subTokenKey(token);
    const clash = await db.subscription.findUnique({ where: { tokenKey } });
    if (!clash) break;
  }

  const subscription = await db.subscription.create({
    data: {
      token,
      tokenKey,
      name: params.label?.trim() || 'Device',
      deviceLabel: params.label?.trim() || null,
      state: 'ACTIVE',
      createdVia: params.via ?? 'WEB',
      userId: user.id,
      nodeId: masterNode.id,
    },
  });

  const { isStrictNodeInboundMode, resolveInboundEligibility } = await import('@/lib/nodeInboundPolicy');
  const strictMode = isStrictNodeInboundMode(
    activeNodes.some((n) => (n.nodeInbounds?.length ?? 0) > 0)
  );
  const clientTags = DEFAULT_CLIENT_TAGS;
  const targets = strictMode || isAdmin ? activeNodes : [masterNode];

  for (const node of targets) {
    const metaTags = (node.nodeInbounds || []).map((m) => m.inboundTag);
    const fallbackTags = await resolveNodeTags(node, clientTags);
    const tags = Array.from(new Set([...metaTags, ...fallbackTags]));
    for (const tag of tags) {
      const meta = (node.nodeInbounds || []).find((m) => m.inboundTag === tag);
      const { assign, nodeInboundId } = resolveInboundEligibility({
        isAdmin,
        isMaster: Boolean(node.isMaster),
        inboundTag: tag,
        meta,
        strictMode,
      });
      if (!assign) continue;

      // SubscriptionInbound.xrayUuid is @unique; static nodes store a unique
      // per-row placeholder here and emit node.adminUuid when building links.
      const uuid = crypto.randomUUID();

      await db.subscriptionInbound.create({
        data: {
          subscriptionId: subscription.id,
          nodeId: node.id,
          nodeInboundId,
          inboundTag: tag,
          xrayUuid: uuid,
        },
      });
      await db.uuidHistory.create({
        data: { subscriptionId: subscription.id, nodeId: node.id, inboundTag: tag, xrayUuid: uuid },
      });

      if (!isStaticNode(node)) {
        try {
          await addVlessUser(node.apiHost, tag, `${subscription.id}_${tag}_${uuid}`, uuid);
        } catch (err) {
          // The core reconciler re-adds missing users; a node being down must not
          // deny the user a device they can already see.
          console.error(`[deviceService] Failed to provision ${tag} on ${node.name}:`, err);
        }
      }
    }
  }

  await refreshTokenCache();
  void notifyTokenCacheRefresh();

  try {
    await ensureDeviceAwgPeers(subscription.id);
  } catch (err) {
    console.error(`[deviceService] Failed to provision AWG peers for ${subscription.id}:`, err);
  }

  void sendSubscriptionWebhook({
    event: 'subscription.created',
    subscription: {
      id: subscription.id,
      name: subscription.name,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
    },
  }).catch(() => {});

  return { ok: true, subscriptionId: subscription.id, token };
}

/** Removes every UUID of a subscription from Xray, including pending expiries. */
async function withdrawUuids(subscriptionId: string): Promise<void> {
  const inbounds = await db.subscriptionInbound.findMany({
    where: { subscriptionId },
    include: { node: true },
  });

  for (const inbound of inbounds) {
    if (isStaticNode(inbound.node)) continue;
    try {
      await removeVlessUser(
        inbound.node.apiHost,
        inbound.inboundTag,
        `${subscriptionId}_${inbound.inboundTag}_${inbound.xrayUuid}`
      );
    } catch (err) {
      console.error(`[deviceService] Failed to remove ${inbound.inboundTag} from ${inbound.node.name}:`, err);
    }
  }

  // Pending rotations are still valid in Xray until they expire, so a revoke or
  // suspension that ignored them would leave a working credential behind.
  const expiring = await db.expiringUuid.findMany({ where: { subscriptionId } });
  for (const entry of expiring) {
    const node = await db.node.findUnique({ where: { id: entry.nodeId } });
    if (node && !isStaticNode(node)) {
      try {
        await removeVlessUser(node.apiHost, entry.inboundTag, entry.xrayEmail);
      } catch (err) {
        console.error(`[deviceService] Failed to remove expiring UUID ${entry.xrayUuid}:`, err);
      }
    }
  }
  await db.expiringUuid.deleteMany({ where: { subscriptionId } });
}

/**
 * Revokes a device permanently.
 *
 * The row is kept (audit, traffic history) but no longer grants access: the token
 * answers 404 and the reconciler ignores it because of its state.
 */
export async function revokeDevice(subscriptionId: string): Promise<DeviceResult> {
  const sub = await db.subscription.findUnique({ where: { id: subscriptionId } });
  if (!sub) return { ok: false, error: 'NOT_FOUND' };

  await withdrawUuids(subscriptionId);
  try {
    await withdrawDeviceAwgPeers(subscriptionId);
  } catch (err) {
    console.error(`[deviceService] Failed to withdraw AWG peers for ${subscriptionId}:`, err);
  }
  await db.subscription.update({
    where: { id: subscriptionId },
    data: { state: 'REVOKED', revokedAt: new Date() },
  });

  void notifyTokenCacheRefresh();
  void sendSubscriptionWebhook({ event: 'subscription.deleted', subscription: { id: subscriptionId } }).catch(() => {});

  return { ok: true, subscriptionId };
}

/**
 * Pauses a device without consuming its slot permanently.
 *
 * Inbound rows stay so a resume restores the same client configuration, while the
 * state keeps the reconciler from putting the user back into Xray.
 */
export async function suspendDevice(subscriptionId: string): Promise<DeviceResult> {
  const sub = await db.subscription.findUnique({ where: { id: subscriptionId } });
  if (!sub) return { ok: false, error: 'NOT_FOUND' };
  if (sub.state === 'REVOKED') return { ok: false, error: 'REVOKED' };

  await withdrawUuids(subscriptionId);
  try {
    await withdrawDeviceAwgPeers(subscriptionId);
  } catch (err) {
    console.error(`[deviceService] Failed to withdraw AWG peers for ${subscriptionId}:`, err);
  }
  await db.subscription.update({ where: { id: subscriptionId }, data: { state: 'SUSPENDED' } });
  void notifyTokenCacheRefresh();
  return { ok: true, subscriptionId };
}

export async function resumeDevice(subscriptionId: string): Promise<DeviceResult> {
  const sub = await db.subscription.findUnique({
    where: { id: subscriptionId },
    include: { inbounds: { include: { node: true } } },
  });
  if (!sub) return { ok: false, error: 'NOT_FOUND' };
  if (sub.state === 'REVOKED') return { ok: false, error: 'REVOKED' };

  for (const inbound of sub.inbounds) {
    if (isStaticNode(inbound.node)) continue;
    try {
      await addVlessUser(
        inbound.node.apiHost,
        inbound.inboundTag,
        `${sub.id}_${inbound.inboundTag}_${inbound.xrayUuid}`,
        inbound.xrayUuid
      );
    } catch (err) {
      console.error(`[deviceService] Failed to restore ${inbound.inboundTag}:`, err);
    }
  }

  try {
    await restoreDeviceAwgPeers(subscriptionId);
  } catch (err) {
    console.error(`[deviceService] Failed to restore AWG peers for ${subscriptionId}:`, err);
  }

  // Resuming is also the confirmation: the user saw why the device was paused and
  // said "yes, this is mine". Adopting the pending identity here is what makes the
  // next fetch succeed instead of pausing the device again immediately.
  const adoptIdentity = Boolean(sub.pendingUaFamily);

  await db.subscription.update({
    where: { id: subscriptionId },
    data: {
      state: 'ACTIVE',
      revokedAt: null,
      pendingReason: null,
      pendingAt: null,
      ...(adoptIdentity
        ? {
            uaFamily: sub.pendingUaFamily,
            uaPlatform: sub.pendingUaPlatform,
            uaRawHash: sub.pendingUaRawHash,
            pendingUaFamily: null,
            pendingUaPlatform: null,
            pendingUaRawHash: null,
          }
        : {}),
    },
  });
  void notifyTokenCacheRefresh();
  return { ok: true, subscriptionId };
}

export interface DeviceSummary {
  id: string;
  label: string | null;
  state: string;
  token: string;
  createdAt: Date;
  lastFetched: Date | null;
  lastSeenAt: Date | null;
  inboundCount: number;
}

export async function listDevices(userId: string): Promise<DeviceSummary[]> {
  const rows = await db.subscription.findMany({
    where: { userId },
    include: { _count: { select: { inbounds: true } } },
    orderBy: { createdAt: 'asc' },
  });

  return rows.map((row) => ({
    id: row.id,
    label: row.deviceLabel ?? row.name,
    state: row.state,
    token: row.token,
    createdAt: row.createdAt,
    lastFetched: row.lastFetched,
    lastSeenAt: row.lastSeenAt,
    inboundCount: row._count.inbounds,
  }));
}

/** True when this subscription belongs to the user; used by portal actions. */
export async function deviceBelongsTo(subscriptionId: string, userId: string): Promise<boolean> {
  const sub = await db.subscription.findUnique({
    where: { id: subscriptionId },
    select: { userId: true },
  });
  return sub?.userId === userId;
}
