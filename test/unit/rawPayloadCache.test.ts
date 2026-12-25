import { describe, it, expect, beforeEach } from 'vitest';
import { putRawPayload, takeRawPayload, __resetRawPayloadCacheForTests } from '@/lib/rawPayloadCache';

beforeEach(() => {
  __resetRawPayloadCacheForTests();
});

describe('raw payload hand-off', () => {
  it('returns the payload exactly once', () => {
    const id = putRawPayload('base64-payload');
    expect(takeRawPayload(id)).toBe('base64-payload');
    expect(takeRawPayload(id)).toBeNull();
  });

  it('does not accept a guessed id', () => {
    putRawPayload('payload');
    expect(takeRawPayload('not-an-id')).toBeNull();
  });

  it('expires after the TTL', () => {
    const now = 1_000;
    const id = putRawPayload('payload', now);
    expect(takeRawPayload(id, now + 16_000)).toBeNull();
  });

  it('generates unguessable, unique ids', () => {
    const ids = new Set(Array.from({ length: 100 }, () => putRawPayload('x')));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id.length).toBeGreaterThanOrEqual(20);
  });
});
