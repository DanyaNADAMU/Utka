/**
 * In-process abuse limiting for the token space.
 *
 * The edge already sheds floods and unknown-path scans; this layer exists for the
 * two things nginx cannot see: how often one *token* is fetched, and whether one
 * address has spent its 404 budget. Counters live in memory because the token
 * space is static — a restart resets budgets to "generous", never to "deny".
 */
const TOKEN_CAPACITY = Number(process.env.SUB_TOKEN_BURST) || 30;
const TOKEN_REFILL_PER_SECOND = Number(process.env.SUB_TOKEN_REFILL) || 0.5;

const FAILURE_WINDOW_MS = Number(process.env.SUB_FAIL_WINDOW_MS) || 10 * 60_000;
const FAILURE_THRESHOLD = Number(process.env.SUB_FAIL_THRESHOLD) || 20;
const BLOCK_MS = Number(process.env.SUB_BLOCK_MS) || 10 * 60_000;

const MAX_TRACKED = 50_000;

interface Bucket {
  tokens: number;
  updatedAt: number;
}

const buckets = new Map<string, Bucket>();
const failures = new Map<string, { count: number; windowStart: number }>();
const blockedUntil = new Map<string, number>();

function evictIfNeeded(map: Map<string, unknown>): void {
  if (map.size <= MAX_TRACKED) return;
  // Map preserves insertion order; dropping the oldest entries bounds memory
  // without needing an LRU implementation for state that expires anyway.
  const excess = map.size - MAX_TRACKED;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    if (++removed >= excess) break;
  }
}

/**
 * Token bucket per subscription key.
 *
 * A normal client fetches every few hours (and twice per fetch when Clash
 * conversion is involved), so the limit is only reachable by something that is
 * not a client.
 */
export function allowTokenFetch(key: string, now = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket) {
    evictIfNeeded(buckets);
    buckets.set(key, { tokens: TOKEN_CAPACITY - 1, updatedAt: now });
    return true;
  }

  const elapsedSeconds = Math.max(0, (now - bucket.updatedAt) / 1000);
  const tokens = Math.min(TOKEN_CAPACITY, bucket.tokens + elapsedSeconds * TOKEN_REFILL_PER_SECOND);
  bucket.updatedAt = now;

  if (tokens < 1) {
    bucket.tokens = tokens;
    return false;
  }

  bucket.tokens = tokens - 1;
  return true;
}

/** Records a failed lookup. Repeated misses are what a scan looks like. */
export function recordFailure(address: string, now = Date.now()): void {
  const entry = failures.get(address);
  if (!entry || now - entry.windowStart > FAILURE_WINDOW_MS) {
    evictIfNeeded(failures);
    failures.set(address, { count: 1, windowStart: now });
    return;
  }

  entry.count += 1;
  if (entry.count >= FAILURE_THRESHOLD) {
    evictIfNeeded(blockedUntil);
    blockedUntil.set(address, now + BLOCK_MS);
    failures.delete(address);
  }
}

export function isBlocked(address: string, now = Date.now()): boolean {
  const until = blockedUntil.get(address);
  if (until === undefined) return false;
  if (until <= now) {
    blockedUntil.delete(address);
    return false;
  }
  return true;
}

export function retryAfterSeconds(address: string, now = Date.now()): number {
  const until = blockedUntil.get(address) ?? now;
  return Math.max(1, Math.ceil((until - now) / 1000));
}

export function __resetRateLimitForTests(): void {
  buckets.clear();
  failures.clear();
  blockedUntil.clear();
}
