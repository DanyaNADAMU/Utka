import { Prisma } from '@prisma/client';
import db from '@/lib/db';

/**
 * Daily traffic chart data for the admin panel.
 *
 * The dashboard used to call `groupBy({ by: ['timestamp'] })` and fold the result in
 * JS, which returns one row per history batch (tens of thousands) and runs again on
 * every server render - and the panel re-renders every 5 seconds per open tab.
 * Grouping by day in SQL keeps the payload at 14 rows and the cache keeps repeated
 * renders off the database entirely.
 */

export interface DailyTrafficPoint {
  date: string;
  up: string;
  down: string;
}

const CACHE_TTL_MS = 60_000;

let cached: { at: number; days: number; data: DailyTrafficPoint[] } | null = null;

function toDateKey(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return date.toISOString().slice(0, 10);
}

export async function getDailyTraffic(days = 14): Promise<DailyTrafficPoint[]> {
  const now = Date.now();
  if (cached && cached.days === days && now - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const rows = await db.$queryRaw<{ day: Date; up: bigint; down: bigint }[]>(Prisma.sql`
    SELECT date_trunc('day', "timestamp" AT TIME ZONE 'UTC')::date AS day,
           COALESCE(SUM("up"), 0)::bigint AS up,
           COALESCE(SUM("down"), 0)::bigint AS down
    FROM "TrafficHistory"
    WHERE "timestamp" >= ${since}
    GROUP BY 1
    ORDER BY 1
  `);

  const byDate = new Map<string, { up: bigint; down: bigint }>();
  for (const row of rows) {
    byDate.set(toDateKey(row.day), { up: BigInt(row.up), down: BigInt(row.down) });
  }

  const data: DailyTrafficPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date();
    day.setUTCDate(day.getUTCDate() - i);
    const key = toDateKey(day);
    const sums = byDate.get(key) ?? { up: BigInt(0), down: BigInt(0) };
    data.push({ date: key, up: sums.up.toString(), down: sums.down.toString() });
  }

  cached = { at: now, days, data };
  return data;
}

/** Test hook: drops the process-local cache. */
export function resetDailyTrafficCache(): void {
  cached = null;
}