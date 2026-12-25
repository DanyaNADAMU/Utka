import db from '@/lib/db';

/**
 * In-memory set of known subscription keys, used to reject scans without a query.
 *
 * The set is an optimisation, never an authority: a miss still falls through to
 * the database unless the caller has already exhausted its failure budget. That
 * asymmetry is deliberate — a cache that can deny a valid token would break every
 * client created between two refreshes, which is exactly the bug the deployment
 * is most likely to hit.
 */
const knownKeys = new Set<string>();
let lastWatermark: Date | null = null;
let warmed = false;

const REFRESH_INTERVAL_MS = 3000;

export function isTokenCacheWarm(): boolean {
  return warmed;
}

export function isKnownToken(key: string): boolean {
  return knownKeys.has(key);
}

/** Full reload. Called on process start and whenever a write must be visible now. */
export async function refreshTokenCache(): Promise<void> {
  try {
    const rows = await db.subscription.findMany({
      where: { tokenKey: { not: null } },
      select: { tokenKey: true, updatedAt: true },
    });
    knownKeys.clear();
    let newest = new Date(0);
    for (const row of rows) {
      if (row.tokenKey) knownKeys.add(row.tokenKey);
      if (row.updatedAt > newest) newest = row.updatedAt;
    }
    lastWatermark = newest;
    warmed = true;
  } catch (err) {
    // A cold cache only costs a query per miss; it must never fail a request.
    console.error('[TokenCache] Refresh failed:', err);
  }
}

/**
 * Picks up rows written by another process since the previous sync.
 *
 * `utka-web`, `utka-core` and `utka-sub` may run as separate containers, so an
 * in-process event bus cannot carry this; a watermark on `updatedAt` can.
 */
export async function syncTokenCache(): Promise<void> {
  if (!warmed) {
    await refreshTokenCache();
    return;
  }

  const since = lastWatermark ?? new Date(0);
  try {
    const rows = await db.subscription.findMany({
      where: { tokenKey: { not: null }, updatedAt: { gt: since } },
      select: { tokenKey: true, updatedAt: true },
    });
    if (rows.length === 0) return;

    // Reload instead of merging: a revoked device keeps its row, but key churn is
    // rare enough that a full read is both simpler and impossible to get wrong.
    await refreshTokenCache();
  } catch (err) {
    console.error('[TokenCache] Incremental sync failed:', err);
  }
}

export function startTokenCacheSync(): NodeJS.Timeout {
  const timer = setInterval(() => {
    void syncTokenCache();
  }, REFRESH_INTERVAL_MS);
  timer.unref?.();
  return timer;
}

/**
 * Asks the delivery process to refresh immediately after a write.
 *
 * Best effort on purpose: the periodic sync exists precisely so that a dropped
 * notification delays a device by seconds instead of breaking it.
 */
export async function notifyTokenCacheRefresh(): Promise<void> {
  const base = process.env.SUB_INTERNAL_URL || process.env.SUB_URL;
  if (!base) return;
  try {
    await fetch(new URL('/internal/cache/refresh', base), {
      method: 'POST',
      signal: AbortSignal.timeout(1000),
    });
  } catch {
    // The next periodic sync will pick the row up.
  }
}

/** Test seam: drop all state so each test starts from a cold cache. */
export function __resetTokenCacheForTests(): void {
  knownKeys.clear();
  lastWatermark = null;
  warmed = false;
}
