import { describe, it, expect, beforeEach } from 'vitest';
import {
  allowTokenFetch,
  isBlocked,
  recordFailure,
  retryAfterSeconds,
  __resetRateLimitForTests,
} from '@/lib/subRateLimit';

const MINUTE = 60_000;

beforeEach(() => {
  __resetRateLimitForTests();
  delete process.env.SUB_TOKEN_BURST;
  delete process.env.SUB_TOKEN_REFILL;
  delete process.env.SUB_FAIL_THRESHOLD;
});

describe('per-token bucket', () => {
  it('allows a normal client polling cadence indefinitely', () => {
    let now = 0;
    for (let hour = 0; hour < 72; hour += 1) {
      now = hour * 60 * MINUTE;
      expect(allowTokenFetch('key', now)).toBe(true);
      expect(allowTokenFetch('key', now + 1000)).toBe(true); // conversion pass
    }
  });

  it('refuses a burst that cannot be a client', () => {
    const now = 1000;
    let allowed = 0;
    for (let i = 0; i < 100; i += 1) {
      if (allowTokenFetch('key', now)) allowed += 1;
    }
    expect(allowed).toBeLessThan(100);
  });

  it('refills over time', () => {
    const now = 1000;
    let allowed = 0;
    for (let i = 0; i < 100; i += 1) {
      if (allowTokenFetch('key', now)) allowed += 1;
    }
    const afterBurst = allowed;

    // Ten minutes at half a token per second is far more than the capacity.
    allowed = 0;
    for (let i = 0; i < 100; i += 1) {
      if (allowTokenFetch('key', now + 10 * MINUTE)) allowed += 1;
    }
    expect(afterBurst).toBeGreaterThan(0);
    expect(allowed).toBeGreaterThan(0);
  });

  it('keeps separate budgets per token', () => {
    const now = 0;
    for (let i = 0; i < 100; i += 1) allowTokenFetch('busy', now);
    expect(allowTokenFetch('idle', now)).toBe(true);
  });
});

describe('failure budget', () => {
  it('blocks an address only after repeated misses', () => {
    const now = 0;
    for (let i = 0; i < 19; i += 1) recordFailure('203.0.113.9', now);
    expect(isBlocked('203.0.113.9', now)).toBe(false);

    recordFailure('203.0.113.9', now);
    expect(isBlocked('203.0.113.9', now)).toBe(true);
  });

  it('forgets a window that has aged out', () => {
    const now = 0;
    for (let i = 0; i < 19; i += 1) recordFailure('203.0.113.9', now);
    // A fresh window starts after the old one expires.
    recordFailure('203.0.113.9', now + 11 * MINUTE);
    expect(isBlocked('203.0.113.9', now + 11 * MINUTE)).toBe(false);
  });

  it('releases the block when it expires', () => {
    const now = 0;
    for (let i = 0; i < 20; i += 1) recordFailure('203.0.113.9', now);
    expect(isBlocked('203.0.113.9', now)).toBe(true);
    expect(isBlocked('203.0.113.9', now + 11 * MINUTE)).toBe(false);
  });

  it('reports a positive retry delay while blocked', () => {
    const now = 0;
    for (let i = 0; i < 20; i += 1) recordFailure('203.0.113.9', now);
    expect(retryAfterSeconds('203.0.113.9', now)).toBeGreaterThan(0);
    expect(retryAfterSeconds('198.51.100.1', now)).toBeGreaterThan(0);
  });
});
