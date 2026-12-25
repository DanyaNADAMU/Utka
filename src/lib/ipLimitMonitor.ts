import db from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { queryUsersStats } from '@/lib/xray';
import { observeDeviceIps } from '@/lib/deviceSessions';
import { suspendDevice } from '@/lib/deviceService';
import { sendSubscriptionWebhook } from '@/lib/webhook';

/**
 * Turns Xray's online-address report into per-device verdicts.
 *
 * Only ACTIVE devices are considered. LEGACY rows are never inspected, never
 * notified and never suspended — the migration promise is that existing links keep
 * behaving exactly as they did, and a new limit would break it.
 */

export interface IpLimitSummary {
  skipped: boolean;
  examined: number;
  notified: number;
  suspended: number;
  reason?: string;
}

function isStatic(apiHost: string | null | undefined): boolean {
  return !apiHost || apiHost === 'static' || apiHost === 'none';
}

/** Emails are `<subscriptionId>_<inboundTag>_<uuid>`; the first segment is enough. */
function subscriptionIdFromEmail(email: string): string | null {
  const parts = email.split('_');
  if (parts.length < 3) return null;
  const id = parts[0];
  // Subscription ids are UUIDs; anything else is not ours to act on.
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

export async function runIpLimitSweep(now = Date.now()): Promise<IpLimitSummary> {
  const settings = await getSettings();
  const limit = Number(settings.MAX_CONCURRENT_IPS) || 0;
  if (limit <= 0) {
    return { skipped: true, examined: 0, notified: 0, suspended: 0 };
  }

  const nodes = await db.node.findMany({ where: { isActive: true } });
  const addresses = new Set<string>();
  const reachableNodes = nodes.filter((node) => !isStatic(node.apiHost));

  if (reachableNodes.length === 0) {
    return { skipped: true, examined: 0, notified: 0, suspended: 0, reason: 'NO_REACHABLE_NODE' };
  }

  for (const node of reachableNodes) {
    const stats = await queryUsersStats(node.apiHost);
    // `null` means the node did not answer. Distinguishing that from "nobody is
    // online" is the whole reason the query returns null rather than an empty map:
    // an outage must not expire a device's window and produce a false suspension.
    if (stats === null) continue;

    for (const user of stats) {
      const subscriptionId = subscriptionIdFromEmail(user.email);
      if (!subscriptionId) continue;
      for (const entry of user.ips) {
        if (entry.ip) addresses.add(`${subscriptionId} ${entry.ip}`);
      }
    }
  }

  const bySubscription = new Map<string, string[]>();
  for (const pair of addresses) {
    const space = pair.indexOf(' ');
    const id = pair.slice(0, space);
    const ip = pair.slice(space + 1);
    const list = bySubscription.get(id) ?? [];
    list.push(ip);
    bySubscription.set(id, list);
  }

  if (bySubscription.size === 0) {
    return { skipped: false, examined: 0, notified: 0, suspended: 0 };
  }

  const devices = await db.subscription.findMany({
    where: { id: { in: [...bySubscription.keys()] }, state: 'ACTIVE' },
    include: { user: true },
  });

  let notified = 0;
  let suspended = 0;

  for (const device of devices) {
    const ips = bySubscription.get(device.id) ?? [];
    const { verdict, distinct } = observeDeviceIps({ subscriptionId: device.id, ips, now }, limit);

    if (verdict === 'ok') {
      if (device.pendingReason === 'IP_LIMIT') {
        await db.subscription.update({
          where: { id: device.id },
          data: { pendingReason: null, pendingAt: null },
        });
      }
      continue;
    }

    const isNewNotification = device.pendingReason !== 'IP_LIMIT';
    await db.subscription.update({
      where: { id: device.id },
      data: {
        pendingReason: 'IP_LIMIT',
        pendingAt: device.pendingAt ?? new Date(now),
      },
    });

    if (isNewNotification) {
      notified += 1;
      console.warn(
        `[IpLimit] Device ${device.id} is using ${distinct} addresses (limit ${limit}); notifying`
      );
      void sendSubscriptionWebhook({
        event: 'device.pending',
        subscription: {
          id: device.id,
          reason: 'IP_LIMIT',
          userEmail: device.user?.email ?? null,
          userName: device.user?.name ?? null,
        },
      }).catch(() => {});
    }

    if (verdict === 'suspend') {
      console.warn(`[IpLimit] Device ${device.id} exceeded the limit for the whole grace period; pausing`);
      await suspendDevice(device.id);
      suspended += 1;
    }
  }

  return { skipped: false, examined: devices.length, notified, suspended };
}

/**
 * Interval guard for the core loop.
 *
 * The sweep is deliberately slower than the traffic poller: addresses change on a
 * scale of minutes, and a tight loop would multiply Xray gRPC load per node for no
 * extra signal.
 */
let lastRunAt = 0;

export async function maybeRunIpLimitSweep(now = Date.now()): Promise<void> {
  const intervalMs = (Number(process.env.IP_LIMIT_SWEEP_SECONDS) || 45) * 1000;
  if (now - lastRunAt < intervalMs) return;
  lastRunAt = now;

  try {
    await runIpLimitSweep(now);
  } catch (err) {
    console.error('[IpLimit] Sweep failed:', err);
  }
}

export function __resetIpLimitMonitorForTests(): void {
  lastRunAt = 0;
}
