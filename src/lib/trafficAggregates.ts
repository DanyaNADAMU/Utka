import { Prisma } from '@prisma/client';
import db from '@/lib/db';

/**
 * Windowed traffic aggregation shared by the core worker and the web panel.
 *
 * The previous implementation issued three `aggregate()` queries per entity
 * (hour / day / month), which on production meant 5544 sequential round trips per
 * sweep, each one a sequential scan of the whole history table. A single grouped
 * query with FILTER clauses returns exactly the same numbers in one pass.
 */

export interface WindowSums {
  up: bigint;
  down: bigint;
}

export interface AggregateWindows {
  h1: WindowSums;
  d1: WindowSums;
  mo1: WindowSums;
}

export interface WindowStarts {
  h1: Date;
  d1: Date;
  mo1: Date;
}

export interface AggregateRow {
  id: string;
  h1_up: bigint;
  h1_down: bigint;
  d1_up: bigint;
  d1_down: bigint;
  mo1_up: bigint;
  mo1_down: bigint;
}

export type HistoryTable = 'TrafficHistory' | 'UuidTrafficHistory';
export type HistoryKey = 'subscriptionId' | 'xrayUuid';

export function emptyWindowSums(): WindowSums {
  return { up: BigInt(0), down: BigInt(0) };
}

export function emptyWindows(): AggregateWindows {
  return { h1: emptyWindowSums(), d1: emptyWindowSums(), mo1: emptyWindowSums() };
}

export function windowStarts(now: Date = new Date()): WindowStarts {
  return {
    h1: new Date(now.getTime() - 60 * 60 * 1000),
    d1: new Date(now.getTime() - 24 * 60 * 60 * 1000),
    mo1: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
  };
}

/**
 * Builds one grouped query returning the three windows for every entity that has
 * history inside the widest window. Identifiers are compile-time constants, never
 * user input, so they are inlined; every boundary is a bound parameter.
 */
export function buildWindowsQuery(
  table: HistoryTable,
  key: HistoryKey,
  since: WindowStarts
): Prisma.Sql {
  return Prisma.sql`
    SELECT ${Prisma.raw(`"${key}"`)} AS id,
      COALESCE(SUM("up")   FILTER (WHERE "timestamp" >= ${since.h1}), 0)::bigint AS h1_up,
      COALESCE(SUM("down") FILTER (WHERE "timestamp" >= ${since.h1}), 0)::bigint AS h1_down,
      COALESCE(SUM("up")   FILTER (WHERE "timestamp" >= ${since.d1}), 0)::bigint AS d1_up,
      COALESCE(SUM("down") FILTER (WHERE "timestamp" >= ${since.d1}), 0)::bigint AS d1_down,
      COALESCE(SUM("up")   FILTER (WHERE "timestamp" >= ${since.mo1}), 0)::bigint AS mo1_up,
      COALESCE(SUM("down") FILTER (WHERE "timestamp" >= ${since.mo1}), 0)::bigint AS mo1_down
    FROM ${Prisma.raw(`"${table}"`)}
    WHERE "timestamp" >= ${since.mo1}
    GROUP BY 1
  `;
}

export function windowsFromRow(row: AggregateRow | undefined): AggregateWindows {
  if (!row) return emptyWindows();
  const big = (value: bigint | null | undefined) => (value == null ? BigInt(0) : BigInt(value));
  return {
    h1: { up: big(row.h1_up), down: big(row.h1_down) },
    d1: { up: big(row.d1_up), down: big(row.d1_down) },
    mo1: { up: big(row.mo1_up), down: big(row.mo1_down) },
  };
}

/**
 * Merges grouped rows into an id-keyed map, giving every known entity an entry even
 * when it has no history inside the window. Downstream code (updateStateObj) reads
 * cached entries without null checks, so a missing key would crash the tick.
 */
export function mergeWindows(
  ids: Iterable<string>,
  rows: AggregateRow[]
): Record<string, AggregateWindows> {
  const byId = new Map<string, AggregateRow>();
  for (const row of rows) byId.set(row.id, row);

  const result: Record<string, AggregateWindows> = {};
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    result[id] = windowsFromRow(byId.get(id));
  }
  return result;
}

/** Aggregated per-uuid windows plus the totals map, in three queries flat. */
export class TrafficAggregator {
  async fetchSubscriptionWindows(since: WindowStarts): Promise<AggregateRow[]> {
    return db.$queryRaw<AggregateRow[]>(buildWindowsQuery('TrafficHistory', 'subscriptionId', since));
  }

  async fetchUuidWindows(since: WindowStarts): Promise<AggregateRow[]> {
    return db.$queryRaw<AggregateRow[]>(buildWindowsQuery('UuidTrafficHistory', 'xrayUuid', since));
  }

  /**
   * The previous code derived the uuid set from three `findMany` calls per tick.
   * One UNION keeps identical semantics for a single round trip.
   */
  async fetchKnownUuids(): Promise<string[]> {
    const rows = await db.$queryRaw<{ xrayUuid: string }[]>`
      SELECT DISTINCT "xrayUuid" FROM "SubscriptionInbound"
      UNION SELECT DISTINCT "xrayUuid" FROM "UuidHistory"
      UNION SELECT "xrayUuid" FROM "UuidTrafficLog"
    `;
    return rows.map((row) => row.xrayUuid);
  }
}

export const trafficAggregator = new TrafficAggregator();