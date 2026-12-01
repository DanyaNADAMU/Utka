import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  subscriptionFindMany: vi.fn(),
  uuidTrafficLogFindMany: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  default: {
    $queryRaw: mocks.queryRaw,
    subscription: { findMany: mocks.subscriptionFindMany },
    uuidTrafficLog: { findMany: mocks.uuidTrafficLogFindMany },
  },
}));

import { calculateAggregations } from '@/core';

function uuidRow(id: string) {
  return {
    id,
    h1_up: BigInt(1),
    h1_down: BigInt(1),
    d1_up: BigInt(2),
    d1_down: BigInt(2),
    mo1_up: BigInt(3),
    mo1_down: BigInt(3),
  };
}

const { queryRaw, subscriptionFindMany, uuidTrafficLogFindMany } = mocks;

function sqlOf(arg: unknown): string {
  if (arg && typeof arg === 'object' && 'sql' in arg) {
    return String((arg as { sql: string }).sql);
  }
  return '';
}

function totalCalls(): number {
  return queryRaw.mock.calls.length + subscriptionFindMany.mock.calls.length + uuidTrafficLogFindMany.mock.calls.length;
}

describe('calculateAggregations query budget', () => {
  beforeEach(() => {
    queryRaw.mockReset();
    subscriptionFindMany.mockReset();
    uuidTrafficLogFindMany.mockReset();

    // Two grouped queries arrive as Prisma.Sql objects, the uuid set as a tagged template.
    queryRaw.mockImplementation(async (...args: unknown[]) => {
      const first = args[0] as { sql?: string } | TemplateStringsArray;
      if (Array.isArray(first)) return [];
      return [];
    });
    subscriptionFindMany.mockResolvedValue([]);
    uuidTrafficLogFindMany.mockResolvedValue([]);
  });

  it('issues a constant number of queries regardless of entity count', async () => {
    await calculateAggregations();
    const baseline = totalCalls();

    // Ten thousand uuids used to mean thirty thousand aggregate calls per sweep.
    queryRaw.mockImplementation(async (...args: unknown[]) => {
      const first = args[0] as { sql?: string } | TemplateStringsArray;
      if (Array.isArray(first)) {
        return Array.from({ length: 10_000 }, (_, i) => ({ xrayUuid: `uuid-${i}` }));
      }
      if (sqlOf(first).includes('"UuidTrafficHistory"')) {
        return Array.from({ length: 10_000 }, (_, i) => uuidRow(`uuid-${i}`));
      }
      return [];
    });

    await calculateAggregations();

    expect(totalCalls() - baseline).toBe(5);
  });
});