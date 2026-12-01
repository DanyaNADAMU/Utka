/**
 * Embedded-worker compatibility layer.
 *
 * This module used to be a byte-for-byte copy of core.ts (tick, DB sync,
 * aggregation, compression), which meant every fix had to be applied twice and the
 * copy silently drifted. core.ts is the single implementation; this file only
 * exposes it under the names the embedded entrypoint expects.
 *
 * It is active only when EMBEDDED_WORKER=true (see src/instrumentation.ts). In the
 * standard deployment the worker runs as its own process (node core.js) and nothing
 * imports this module at runtime except the SSE/poll fallbacks, which read the same
 * in-process state objects re-exported below.
 */
import { startTickLoop } from '@/core';

export {
  trafficState,
  uuidTrafficState,
  nodeStatusState,
  trafficEventEmitter,
  tick,
  syncToDbAndAggregate,
  calculateAggregations,
  compressHistory,
} from '@/core';

export type { TrafficState } from '@/core';

let isDaemonRunning = (globalThis as any).utkaEmbeddedDaemonRunning || false;

export function startDaemon(): void {
  if (isDaemonRunning) return;
  isDaemonRunning = true;
  (globalThis as any).utkaEmbeddedDaemonRunning = true;
  console.log('[Daemon] Starting embedded traffic daemon on top of utka-core...');
  startTickLoop();
}