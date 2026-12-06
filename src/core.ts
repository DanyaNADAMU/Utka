import http from 'http';
import { EventEmitter } from 'events';
import db from '@/lib/db';
import {
  getInboundUsers,
  getXraySysStats,
  queryAllUserStats,
  syncNodeUsers,
} from '@/lib/xray';
import { closeHttpServerGracefully } from '@/lib/httpShutdown';
import { cleanupExpiredUuids } from '@/lib/uuidCleanup';
import { maybeSyncAuthentikUsers } from '@/lib/authentikSync';
import { maybeRunIpLimitSweep } from '@/lib/ipLimitMonitor';
import { mergeWindows, trafficAggregator, windowStarts } from '@/lib/trafficAggregates';

// Make BigInt serialize to JSON as string
if (!(BigInt.prototype as any).toJSON) {
  (BigInt.prototype as any).toJSON = function () {
    return this.toString();
  };
}

export interface TrafficState {
  speedUp: bigint;
  speedDown: bigint;
  last5sUp: bigint;
  last5sDown: bigint;
  last1mUp: bigint;
  last1mDown: bigint;
  last1hUp: bigint;
  last1hDown: bigint;
  last1dUp: bigint;
  last1dDown: bigint;
  last1moUp: bigint;
  last1moDown: bigint;
  totalUp: bigint;
  totalDown: bigint;
}

export const trafficEventEmitter = new EventEmitter();
trafficEventEmitter.setMaxListeners(500);

// In-memory state isolated within the worker process
const uncommittedTraffic: Record<string, { up: bigint; down: bigint; subId: string; nodeId: string }> = {};
const uncommittedUuidTraffic: Record<string, { up: bigint; down: bigint; subId: string; nodeId: string }> = {};

const cachedAggregates: Record<
  string,
  {
    h1: { up: bigint; down: bigint };
    d1: { up: bigint; down: bigint };
    mo1: { up: bigint; down: bigint };
    total: { up: bigint; down: bigint };
  }
> = {};

const cachedUuidAggregates: Record<
  string,
  {
    h1: { up: bigint; down: bigint };
    d1: { up: bigint; down: bigint };
    mo1: { up: bigint; down: bigint };
    total: { up: bigint; down: bigint };
  }
> = {};

export const trafficState: Record<string, TrafficState> = {};
export const uuidTrafficState: Record<string, TrafficState> = {};
export const nodeStatusState: Record<string, boolean> = {};

const DEFAULT_RECONCILE_INTERVAL_MS = 60_000;

export interface NodeReconcileTracker {
  syncedOnBoot: Record<string, boolean>;
  lastUptime: Record<string, number | undefined>;
  lastReconcileAt: Record<string, number | undefined>;
  inFlight: Set<string>;
}

export function createNodeReconcileTracker(): NodeReconcileTracker {
  return {
    syncedOnBoot: {},
    lastUptime: {},
    lastReconcileAt: {},
    inFlight: new Set<string>(),
  };
}

const nodeReconcileTracker = createNodeReconcileTracker();

/**
 * Reconciles Xray in-memory users for a node on startup, offline recovery,
 * fast Xray process restart (uptime drop between 5-second ticks), or on a
 * periodic diff-check cadence so isolated RPC mutation failures self-heal.
 */
export async function reconcileNodeIfNeeded(
  node: { id: string; name: string; apiHost: string },
  wasOffline: boolean,
  tracker: NodeReconcileTracker = nodeReconcileTracker,
  deps: {
    getSysStatsFn?: typeof getXraySysStats;
    syncFn?: (nodeId: string, options?: { quietIfUpToDate?: boolean }) => Promise<{ total: number; success: number }>;
    nowMs?: number;
    reconcileIntervalMs?: number;
  } = {}
): Promise<boolean> {
  const getSysStatsFn = deps.getSysStatsFn ?? getXraySysStats;
  const syncFn =
    deps.syncFn ??
    ((nodeId: string, options?: { quietIfUpToDate?: boolean }) =>
      syncNodeUsers(nodeId, db, undefined, getInboundUsers, options));
  const nowMs = deps.nowMs ?? Date.now();
  const reconcileIntervalMs =
    deps.reconcileIntervalMs ??
    (Number(process.env.XRAY_RECONCILE_INTERVAL_MS) || DEFAULT_RECONCILE_INTERVAL_MS);

  const sysStats = await getSysStatsFn(node.apiHost);
  const prevUptime = tracker.lastUptime[node.id];
  const xrayRestarted =
    sysStats !== null &&
    prevUptime !== undefined &&
    sysStats.uptime < prevUptime;

  if (sysStats !== null) {
    tracker.lastUptime[node.id] = sysStats.uptime;
  }

  const lastReconciled = tracker.lastReconcileAt[node.id] ?? 0;
  const intervalElapsed = tracker.syncedOnBoot[node.id] && (nowMs - lastReconciled >= reconcileIntervalMs);
  const urgentSync = !tracker.syncedOnBoot[node.id] || wasOffline || xrayRestarted;
  const needsSync = urgentSync || intervalElapsed;

  if (!needsSync || tracker.inFlight.has(node.id)) {
    return false;
  }

  if (urgentSync) {
    const reason = xrayRestarted
      ? 'Xray uptime drop detected'
      : wasOffline
        ? 'node came back ONLINE'
        : 'initial boot reconciliation';
    console.log(`[Utka-Core] Node ${node.name} (${node.id}): ${reason}. Syncing missing users...`);
  }

  tracker.inFlight.add(node.id);
  try {
    const res = await syncFn(node.id, { quietIfUpToDate: !urgentSync });
    if (res.total === 0 || res.success === res.total) {
      tracker.syncedOnBoot[node.id] = true;
      tracker.lastReconcileAt[node.id] = nowMs;
    }
    return true;
  } catch (err) {
    console.error(`[Utka-Core] User sync failed for node ${node.name} (${node.id}):`, err);
    return false;
  } finally {
    tracker.inFlight.delete(node.id);
  }
}

let isTicking = false;
let dbSyncRunning = false;
let isShuttingDown = false;
let tickTimer: NodeJS.Timeout | null = null;
let activeTickPromise: Promise<void> | null = null;
let activeDbSyncPromise: Promise<unknown> | null = null;

const AGGREGATE_INTERVAL_MS = 60_000;
let lastAggregateAt = 0;
let lastCompressionDay: string | null = null;

/**
 * One-time normalization of legacy docker-compose Xray socket address on boot.
 */
export async function migrateLegacyNodeApiHost(): Promise<void> {
  await db.node.updateMany({
    where: { apiHost: 'xray:7999' },
    data: { apiHost: 'unix:///app/xray/api.sock' },
  });
}

function updateStateObj(
  stateMap: Record<string, TrafficState>,
  id: string,
  live: { up: bigint; down: bigint },
  uncommittedUp: bigint,
  uncommittedDown: bigint,
  agg: any
) {
  stateMap[id] = {
    speedUp: live.up / BigInt(5),
    speedDown: live.down / BigInt(5),
    last5sUp: live.up,
    last5sDown: live.down,
    last1mUp: uncommittedUp,
    last1mDown: uncommittedDown,
    last1hUp: agg.h1.up + uncommittedUp,
    last1hDown: agg.h1.down + uncommittedDown,
    last1dUp: agg.d1.up + uncommittedUp,
    last1dDown: agg.d1.down + uncommittedDown,
    last1moUp: agg.mo1.up + uncommittedUp,
    last1moDown: agg.mo1.down + uncommittedDown,
    totalUp: agg.total.up + uncommittedUp,
    totalDown: agg.total.down + uncommittedDown,
  };
}

export async function tick() {
  if (isTicking || isShuttingDown) return;
  isTicking = true;

  const run = async () => {
    const now = new Date();
    const seconds = now.getSeconds();

    // Identity-provider reconciliation: without it a user removed from Authentik
    // keeps a working subscription forever, because delivery never asks the IdP.
    void maybeSyncAuthentikUsers(now.getTime());

    // Concurrent-address policy: notify first, then pause only if the excess
    // survives the grace period. Disabled while MAX_CONCURRENT_IPS is 0.
    void maybeRunIpLimitSweep(now.getTime());

    const nodes = await db.node.findMany({ where: { isActive: true } });

    const subLiveStats: Record<string, { up: bigint; down: bigint }> = {};
    const subNodeLiveStats: Record<string, { up: bigint; down: bigint; subId: string; nodeId: string }> = {};
    const uuidLiveStats: Record<string, { up: bigint; down: bigint; subId: string; nodeId: string }> = {};

    const apiNodes = nodes.filter(
      (node) => node.apiHost && node.apiHost !== 'static' && node.apiHost !== 'none'
    );

    // Poll and reconcile active nodes in parallel so a stalled remote node does not block local nodes.
    const nodeResults = await Promise.allSettled(
      apiNodes.map(async (node) => {
        const allStats = await queryAllUserStats(node.apiHost, true);

        if (allStats === null) {
          nodeStatusState[node.id] = false;
          nodeReconcileTracker.lastUptime[node.id] = undefined;
          nodeReconcileTracker.syncedOnBoot[node.id] = false;
          nodeReconcileTracker.lastReconcileAt[node.id] = undefined;
          return null;
        }

        const wasOffline = nodeStatusState[node.id] === false;
        nodeStatusState[node.id] = true;

        await reconcileNodeIfNeeded(node, wasOffline);
        return { node, allStats };
      })
    );

    for (const outcome of nodeResults) {
      if (outcome.status !== 'fulfilled' || !outcome.value) continue;
      const { node, allStats } = outcome.value;

      for (const [email, stat] of Object.entries(allStats)) {
        if (stat.up === BigInt(0) && stat.down === BigInt(0)) continue;

        const parts = email.split('_');
        if (parts.length >= 3) {
          const subId = parts[0];
          const uuid = parts[parts.length - 1];

          if (!subLiveStats[subId]) subLiveStats[subId] = { up: BigInt(0), down: BigInt(0) };
          subLiveStats[subId].up += stat.up;
          subLiveStats[subId].down += stat.down;

          const subNodeKey = `${subId}_${node.id}`;
          if (!subNodeLiveStats[subNodeKey]) {
            subNodeLiveStats[subNodeKey] = { up: BigInt(0), down: BigInt(0), subId, nodeId: node.id };
          }
          subNodeLiveStats[subNodeKey].up += stat.up;
          subNodeLiveStats[subNodeKey].down += stat.down;

          if (!uuidLiveStats[uuid]) {
            uuidLiveStats[uuid] = { up: BigInt(0), down: BigInt(0), subId, nodeId: node.id };
          }
          uuidLiveStats[uuid].up += stat.up;
          uuidLiveStats[uuid].down += stat.down;
        }
      }
    }

    // Process UUIDs
    const allKnownUuids = new Set<string>([
      ...Object.keys(cachedUuidAggregates),
      ...Object.keys(uncommittedUuidTraffic),
      ...Object.keys(uuidLiveStats),
    ]);

    for (const uuid of allKnownUuids) {
      const live = uuidLiveStats[uuid] || { up: BigInt(0), down: BigInt(0) };

      if (uuidLiveStats[uuid]) {
        if (!uncommittedUuidTraffic[uuid]) {
          uncommittedUuidTraffic[uuid] = { up: BigInt(0), down: BigInt(0), subId: live.subId, nodeId: live.nodeId };
        }
        uncommittedUuidTraffic[uuid].up += live.up;
        uncommittedUuidTraffic[uuid].down += live.down;
      }

      const uncommitted = uncommittedUuidTraffic[uuid] || { up: BigInt(0), down: BigInt(0) };

      if (!cachedUuidAggregates[uuid]) {
        cachedUuidAggregates[uuid] = {
          h1: { up: BigInt(0), down: BigInt(0) },
          d1: { up: BigInt(0), down: BigInt(0) },
          mo1: { up: BigInt(0), down: BigInt(0) },
          total: { up: BigInt(0), down: BigInt(0) },
        };
      }

      updateStateObj(uuidTrafficState, uuid, live, uncommitted.up, uncommitted.down, cachedUuidAggregates[uuid]);
    }

    // Process Subscriptions
    for (const [subNodeKey, live] of Object.entries(subNodeLiveStats)) {
      if (!uncommittedTraffic[subNodeKey]) {
        uncommittedTraffic[subNodeKey] = { up: BigInt(0), down: BigInt(0), subId: live.subId, nodeId: live.nodeId };
      }
      uncommittedTraffic[subNodeKey].up += live.up;
      uncommittedTraffic[subNodeKey].down += live.down;
    }

    const subscriptions = await db.subscription.findMany({ select: { id: true } });
    for (const sub of subscriptions) {
      const subId = sub.id;
      const live = subLiveStats[subId] || { up: BigInt(0), down: BigInt(0) };

      let totalUncommittedUp = BigInt(0);
      let totalUncommittedDown = BigInt(0);
      for (const data of Object.values(uncommittedTraffic)) {
        if (data.subId === subId) {
          totalUncommittedUp += data.up;
          totalUncommittedDown += data.down;
        }
      }

      if (!cachedAggregates[subId]) {
        cachedAggregates[subId] = {
          h1: { up: BigInt(0), down: BigInt(0) },
          d1: { up: BigInt(0), down: BigInt(0) },
          mo1: { up: BigInt(0), down: BigInt(0) },
          total: { up: BigInt(0), down: BigInt(0) },
        };
      }
      updateStateObj(trafficState, subId, live, totalUncommittedUp, totalUncommittedDown, cachedAggregates[subId]);
    }

    // Emit live update to SSE subscribers
    trafficEventEmitter.emit('update', {
      subscriptions: trafficState,
      uuids: uuidTrafficState,
      nodes: nodeStatusState,
      timestamp: Date.now(),
    });

    // Minute boundary flush and cleanup
    if (seconds < 5 && !dbSyncRunning) {
      dbSyncRunning = true;
      activeDbSyncPromise = Promise.all([syncToDbAndAggregate(), cleanupExpiredUuids()]).finally(() => {
        dbSyncRunning = false;
        activeDbSyncPromise = null;
      });
    }
  };

  activeTickPromise = run()
    .catch((err) => {
      console.error('[Worker] Tick error:', err);
    })
    .finally(() => {
      isTicking = false;
      activeTickPromise = null;
    });
  await activeTickPromise;
}

type CachedWindows = {
  h1: { up: bigint; down: bigint };
  d1: { up: bigint; down: bigint };
  mo1: { up: bigint; down: bigint };
  total: { up: bigint; down: bigint };
};

/**
 * Applies a just-flushed delta to the cached windows so the dashboard stays monotonic
 * between sweeps. The next calculateAggregations() overwrites the entry entirely, so
 * this cannot double count.
 */
function addToCachedWindows(
  cache: Record<string, CachedWindows>,
  id: string,
  up: bigint,
  down: bigint
): void {
  const agg = cache[id];
  if (!agg) return;
  for (const window of [agg.h1, agg.d1, agg.mo1]) {
    window.up += up;
    window.down += down;
  }
}

export async function syncToDbAndAggregate() {
  const subNodeKeys = Object.keys(uncommittedTraffic);
  for (const key of subNodeKeys) {
    const data = uncommittedTraffic[key];
    if (data.up === BigInt(0) && data.down === BigInt(0)) continue;

    const writeData = { up: data.up, down: data.down, subId: data.subId, nodeId: data.nodeId };
    uncommittedTraffic[key] = { up: BigInt(0), down: BigInt(0), subId: data.subId, nodeId: data.nodeId };

    await db.$transaction([
      db.trafficLog.upsert({
        where: { subscriptionId_nodeId: { subscriptionId: writeData.subId, nodeId: writeData.nodeId } },
        update: { up: { increment: writeData.up }, down: { increment: writeData.down }, lastUpdate: new Date() },
        create: { subscriptionId: writeData.subId, nodeId: writeData.nodeId, up: writeData.up, down: writeData.down },
      }),
      db.trafficHistory.create({
        data: { subscriptionId: writeData.subId, nodeId: writeData.nodeId, up: writeData.up, down: writeData.down },
      }),
    ]);

    // The windows are recomputed once a minute; bump them now so a flush does not
    // make the dashboard numbers dip until the next sweep.
    addToCachedWindows(cachedAggregates, writeData.subId, writeData.up, writeData.down);
  }

  const uuids = Object.keys(uncommittedUuidTraffic);
  for (const uuid of uuids) {
    const data = uncommittedUuidTraffic[uuid];
    if (data.up === BigInt(0) && data.down === BigInt(0)) continue;

    const writeData = { up: data.up, down: data.down, subId: data.subId, nodeId: data.nodeId };
    uncommittedUuidTraffic[uuid] = { up: BigInt(0), down: BigInt(0), subId: data.subId, nodeId: data.nodeId };

    await db.$transaction([
      db.uuidTrafficLog.upsert({
        where: { xrayUuid: uuid },
        update: { up: { increment: writeData.up }, down: { increment: writeData.down }, lastUpdate: new Date() },
        create: {
          xrayUuid: uuid,
          subscriptionId: writeData.subId,
          nodeId: writeData.nodeId,
          up: writeData.up,
          down: writeData.down,
        },
      }),
      db.uuidTrafficHistory.create({
        data: {
          xrayUuid: uuid,
          subscriptionId: writeData.subId,
          nodeId: writeData.nodeId,
          up: writeData.up,
          down: writeData.down,
        },
      }),
    ]);

    addToCachedWindows(cachedUuidAggregates, uuid, writeData.up, writeData.down);
  }

  // Aggregates only feed the dashboard and the hourly/daily/monthly windows; they are
  // not part of the accounting flush. Running them on every 5s tick is what used to
  // keep the worker permanently inside this function.
  const nowMs = Date.now();
  if (nowMs - lastAggregateAt >= AGGREGATE_INTERVAL_MS) {
    lastAggregateAt = nowMs;
    await calculateAggregations();
  }

  // The old condition matched every tick inside 00:00-00:59, i.e. up to twelve times
  // per night. Compression is idempotent, so one run per calendar day is enough.
  const now = new Date();
  const dayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  if (now.getHours() === 0 && lastCompressionDay !== dayKey) {
    lastCompressionDay = dayKey;
    compressHistory().catch(console.error);
  }
}

export async function calculateAggregations() {
  const since = windowStarts();

  // Four queries total, independent of the number of subscriptions and uuids.
  // Previously this function issued three `aggregate()` calls per entity, in
  // sequence, which made one sweep take minutes instead of milliseconds.
  const [subs, uuidLogs, subRows, uuidRows, knownUuids] = await Promise.all([
    db.subscription.findMany({
      select: { id: true, traffic: { select: { up: true, down: true } } },
    }),
    db.uuidTrafficLog.findMany({ select: { xrayUuid: true, up: true, down: true } }),
    trafficAggregator.fetchSubscriptionWindows(since),
    trafficAggregator.fetchUuidWindows(since),
    trafficAggregator.fetchKnownUuids(),
  ]);

  const subWindows = mergeWindows(
    subs.map((sub) => sub.id),
    subRows
  );

  for (const sub of subs) {
    let totalUp = BigInt(0);
    let totalDown = BigInt(0);
    for (const t of sub.traffic) {
      totalUp += t.up;
      totalDown += t.down;
    }

    cachedAggregates[sub.id] = {
      ...subWindows[sub.id],
      total: { up: totalUp, down: totalDown },
    };
  }

  const uuidTotals: Record<string, { up: bigint; down: bigint }> = {};
  for (const log of uuidLogs) {
    uuidTotals[log.xrayUuid] = { up: log.up, down: log.down };
  }

  // Every uuid the tick can observe must have a cached entry: updateStateObj reads
  // them without null checks, so the set keeps the old semantics (inbounds, history,
  // logs) while the history rows themselves come from the grouped query.
  const uuidIds = new Set<string>([
    ...knownUuids,
    ...uuidRows.map((row) => row.id),
    ...uuidLogs.map((log) => log.xrayUuid),
  ]);
  const uuidWindows = mergeWindows(uuidIds, uuidRows);

  for (const xrayUuid of uuidIds) {
    const total = uuidTotals[xrayUuid] ?? { up: BigInt(0), down: BigInt(0) };
    cachedUuidAggregates[xrayUuid] = {
      ...uuidWindows[xrayUuid],
      total: { up: total.up, down: total.down },
    };
  }
}

const COMPRESSION_BATCH = 5000;

export async function compressHistory() {
  console.log('[Worker] Compressing old traffic history...');
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 14);

  // Bounded batches: a first run after a long pause can face a large backlog, and
  // reading it in one shot stalls the tick and the event loop with it.
  for (;;) {
    const oldRecords = await db.trafficHistory.findMany({
      where: { timestamp: { lt: cutoff }, isCompressed: false },
      orderBy: { timestamp: 'asc' },
      take: COMPRESSION_BATCH,
    });

    if (oldRecords.length === 0) break;

    const grouped: Record<string, { up: bigint; down: bigint; ids: string[]; nodeId: string }> = {};
    for (const record of oldRecords) {
      const day = record.timestamp.toISOString().split('T')[0];
      const key = `${record.subscriptionId}_${record.nodeId}_${day}`;
      if (!grouped[key]) grouped[key] = { up: BigInt(0), down: BigInt(0), ids: [], nodeId: record.nodeId };
      grouped[key].up += record.up;
      grouped[key].down += record.down;
      grouped[key].ids.push(record.id);
    }
    for (const key of Object.keys(grouped)) {
      const [subId, nodeId, dateStr] = key.split('_');
      const data = grouped[key];
      await db.$transaction([
        db.trafficHistory.create({
          data: {
            subscriptionId: subId,
            nodeId: data.nodeId,
            up: data.up,
            down: data.down,
            timestamp: new Date(dateStr),
            isCompressed: true,
          },
        }),
        db.trafficHistory.deleteMany({ where: { id: { in: data.ids } } }),
      ]);
    }

    if (oldRecords.length < COMPRESSION_BATCH) break;
  }

  for (;;) {
    const oldUuidRecords = await db.uuidTrafficHistory.findMany({
      where: { timestamp: { lt: cutoff }, isCompressed: false },
      orderBy: { timestamp: 'asc' },
      take: COMPRESSION_BATCH,
    });

    if (oldUuidRecords.length === 0) break;

    const groupedUuid: Record<string, { up: bigint; down: bigint; ids: string[]; subId: string; nodeId: string }> = {};
    for (const record of oldUuidRecords) {
      const day = record.timestamp.toISOString().split('T')[0];
      const key = `${record.xrayUuid}_${day}`;
      if (!groupedUuid[key]) {
        groupedUuid[key] = { up: BigInt(0), down: BigInt(0), ids: [], subId: record.subscriptionId, nodeId: record.nodeId };
      }
      groupedUuid[key].up += record.up;
      groupedUuid[key].down += record.down;
      groupedUuid[key].ids.push(record.id);
    }
    for (const key of Object.keys(groupedUuid)) {
      const [uuid, dateStr] = key.split('_');
      const data = groupedUuid[key];
      await db.$transaction([
        db.uuidTrafficHistory.create({
          data: {
            xrayUuid: uuid,
            subscriptionId: data.subId,
            nodeId: data.nodeId,
            up: data.up,
            down: data.down,
            timestamp: new Date(dateStr),
            isCompressed: true,
          },
        }),
        db.uuidTrafficHistory.deleteMany({ where: { id: { in: data.ids } } }),
      ]);
    }

    if (oldUuidRecords.length < COMPRESSION_BATCH) break;
  }
}

/**
 * Creates internal IPC server for Next.js communication
 */
export function createWorkerServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', uptime: process.uptime(), timestamp: Date.now() }));
      return;
    }

    if (url.pathname === '/state') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0',
      });
      res.end(
        JSON.stringify(
          {
            subscriptions: trafficState,
            uuids: uuidTrafficState,
            nodes: nodeStatusState,
            timestamp: Date.now(),
          },
          (key, value) => (typeof value === 'bigint' ? value.toString() : value)
        )
      );
      return;
    }

    if (url.pathname === '/sse') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
      });

      // Send initial snapshot
      const snapshot = `data: ${JSON.stringify(
        {
          subscriptions: trafficState,
          uuids: uuidTrafficState,
          nodes: nodeStatusState,
          timestamp: Date.now(),
        },
        (key, value) => (typeof value === 'bigint' ? value.toString() : value)
      )}\n\n`;
      res.write(snapshot);

      const onUpdate = (data: any) => {
        try {
          const payload = `data: ${JSON.stringify(data, (key, value) =>
            typeof value === 'bigint' ? value.toString() : value
          )}\n\n`;
          res.write(payload);
        } catch {}
      };

      trafficEventEmitter.on('update', onUpdate);

      req.on('close', () => {
        trafficEventEmitter.off('update', onUpdate);
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}

export function startTickLoop() {
  migrateLegacyNodeApiHost()
    .catch(console.error)
    .finally(() => {
      calculateAggregations().catch(console.error);
    });

  const now = Date.now();
  const delay = 5000 - (now % 5000);

  setTimeout(() => {
    tick();
    tickTimer = setInterval(tick, 5000);
  }, delay);
}

export function startWorker() {
  console.log('[Utka-Core] Starting Utka Core Engine (background worker)...');
  const port = Number(process.env.CORE_PORT || process.env.WORKER_PORT) || 8007;
  const host = process.env.CORE_HOST || process.env.WORKER_HOST || '0.0.0.0';

  const server = createWorkerServer();
  server.listen(port, host, () => {
    console.log(`[Utka-Core] Internal stats/IPC server listening on http://${host}:${port}`);
  });

  startTickLoop();

  // Graceful shutdown handling: wait for active tick/DB flush so reset Xray deltas are never lost
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`\n[Worker] Received ${signal}. Shutting down gracefully...`);

    if (tickTimer) clearInterval(tickTimer);

    const waitDeadline = new Promise<void>((resolve) => setTimeout(resolve, 10000));
    if (activeTickPromise) {
      await Promise.race([activeTickPromise, waitDeadline]);
    }
    if (activeDbSyncPromise) {
      await Promise.race([activeDbSyncPromise, waitDeadline]);
    }

    try {
      console.log('[Worker] Flushing pending uncommitted traffic to database...');
      await syncToDbAndAggregate();
    } catch (err) {
      console.error('[Worker] Error during shutdown flush:', err);
    }

    await closeHttpServerGracefully(server);
    console.log('[Worker] HTTP server closed.');

    try {
      await db.$disconnect();
    } catch {}

    console.log('[Utka-Core] Shutdown complete.');
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return { server, shutdown };
}

// Auto-start if executed as main script
if (require.main === module || process.env.RUN_WORKER === 'true' || process.env.RUN_CORE === 'true') {
  startWorker();
}
