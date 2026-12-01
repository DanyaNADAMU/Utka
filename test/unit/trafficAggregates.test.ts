import { describe, it, expect } from 'vitest';
import {
  buildWindowsQuery,
  emptyWindows,
  mergeWindows,
  windowStarts,
  windowsFromRow,
  type AggregateRow,
  type WindowSums,
  type WindowStarts,
} from '@/lib/trafficAggregates';

interface Sample {
  entity: string;
  timestamp: Date;
  up: bigint;
  down: bigint;
}

/**
 * The implementation this replaced: three aggregate() calls per entity, each one a
 * filtered sum over the entity's history. Kept here as the reference the grouped
 * query has to reproduce bit for bit.
 */
function referenceSums(rows: Sample[], entity: string, since: Date): WindowSums {
  let up = BigInt(0);
  let down = BigInt(0);
  for (const row of rows) {
    if (row.entity === entity && row.timestamp >= since) {
      up += row.up;
      down += row.down;
    }
  }
  return { up, down };
}

/** Mimics what PostgreSQL returns for the grouped FILTER query. */
function groupedRows(rows: Sample[], since: WindowStarts): AggregateRow[] {
  const entities = Array.from(new Set(rows.map((row) => row.entity)));
  return entities.map((entity) => {
    const h1 = referenceSums(rows.filter((r) => r.timestamp >= since.mo1), entity, since.h1);
    const d1 = referenceSums(rows.filter((r) => r.timestamp >= since.mo1), entity, since.d1);
    const mo1 = referenceSums(rows.filter((r) => r.timestamp >= since.mo1), entity, since.mo1);
    return {
      id: entity,
      h1_up: h1.up,
      h1_down: h1.down,
      d1_up: d1.up,
      d1_down: d1.down,
      mo1_up: mo1.up,
      mo1_down: mo1.down,
    };
  });
}

describe('traffic window aggregation', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const since = windowStarts(now);

  const rows: Sample[] = [
    // inside every window
    { entity: 'aaa', timestamp: new Date(now.getTime() - 10 * 60 * 1000), up: BigInt(100), down: BigInt(200) },
    // inside day and month, outside the hour
    { entity: 'aaa', timestamp: new Date(now.getTime() - 3 * 60 * 60 * 1000), up: BigInt(5), down: BigInt(6) },
    // inside month only
    { entity: 'aaa', timestamp: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000), up: BigInt(7), down: BigInt(8) },
    // older than the widest window: must be ignored by the query and by the reference
    { entity: 'aaa', timestamp: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000), up: BigInt(999), down: BigInt(999) },
    // second entity, first row exactly on the hour boundary
    { entity: 'bbb', timestamp: since.h1, up: BigInt(1), down: BigInt(2) },
    { entity: 'ccc', timestamp: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000), up: BigInt(3), down: BigInt(4) },
  ];

  it('reproduces the per-entity reference sums', () => {
    const merged = mergeWindows(['aaa', 'bbb', 'ccc', 'no-history'], groupedRows(rows, since));

    for (const entity of ['aaa', 'bbb', 'ccc']) {
      const visible = rows.filter((row) => row.timestamp >= since.mo1);
      expect(merged[entity].h1).toEqual(referenceSums(visible, entity, since.h1));
      expect(merged[entity].d1).toEqual(referenceSums(visible, entity, since.d1));
      expect(merged[entity].mo1).toEqual(referenceSums(visible, entity, since.mo1));
    }

    expect(merged.aaa).toEqual({
      h1: { up: BigInt(100), down: BigInt(200) },
      d1: { up: BigInt(105), down: BigInt(206) },
      mo1: { up: BigInt(112), down: BigInt(214) },
    });
  });

  it('gives every known entity an entry even without history rows', () => {
    const merged = mergeWindows(['no-history'], []);
    expect(merged['no-history']).toEqual(emptyWindows());
  });

  it('ignores rows outside the widest window', () => {
    const merged = mergeWindows(['aaa'], groupedRows(rows, since));
    expect(merged.aaa.mo1).toEqual({ up: BigInt(112), down: BigInt(214) });
  });
});

describe('windowsFromRow', () => {
  it('maps a row into the cache shape', () => {
    expect(
      windowsFromRow({
        id: 'x',
        h1_up: BigInt(1),
        h1_down: BigInt(2),
        d1_up: BigInt(3),
        d1_down: BigInt(4),
        mo1_up: BigInt(5),
        mo1_down: BigInt(6),
      })
    ).toEqual({
      h1: { up: BigInt(1), down: BigInt(2) },
      d1: { up: BigInt(3), down: BigInt(4) },
      mo1: { up: BigInt(5), down: BigInt(6) },
    });
  });

  it('returns zeroed windows when the entity has no row', () => {
    expect(windowsFromRow(undefined)).toEqual(emptyWindows());
  });
});

describe('buildWindowsQuery', () => {
  const since: WindowStarts = windowStarts(new Date('2026-12-01T12:00:00.000Z'));

  it('aggregates all three windows in one grouped statement', () => {
    const query = buildWindowsQuery('UuidTrafficHistory', 'xrayUuid', since);

    expect(query.sql).toContain('FROM "UuidTrafficHistory"');
    expect(query.sql).toContain('GROUP BY 1');
    expect(query.sql.match(/FILTER \(WHERE "timestamp" >=/g)).toHaveLength(6);
    // One scan boundary: rows older than the widest window are dropped up front.
    expect(query.sql).toContain('WHERE "timestamp" >=');
    expect(query.values).toEqual([since.h1, since.h1, since.d1, since.d1, since.mo1, since.mo1, since.mo1]);
  });

  it('selects the requested key column', () => {
    const query = buildWindowsQuery('TrafficHistory', 'subscriptionId', since);
    expect(query.sql).toContain('"subscriptionId" AS id');
  });
});