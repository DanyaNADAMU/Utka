import { describe, it, expect, beforeEach } from 'vitest';
import {
  normalizeAddress,
  observeDeviceIps,
  __resetDeviceSessionsForTests,
} from '@/lib/deviceSessions';

const MINUTE = 60_000;

beforeEach(() => {
  __resetDeviceSessionsForTests();
});

describe('normalizeAddress', () => {
  it('keeps IPv4 addresses whole', () => {
    expect(normalizeAddress('198.51.100.7')).toBe('198.51.100.7');
  });

  it('collapses an IPv6 address to its /64 prefix', () => {
    expect(normalizeAddress('2001:db8:1234:5678:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1234:5678::/64');
    expect(normalizeAddress('2001:db8:1234:5678:1111:2222:3333:4444')).toBe('2001:db8:1234:5678::/64');
  });

  it('handles a bracketed literal with a port', () => {
    expect(normalizeAddress('[2001:db8::1]:443')).toBe('2001:db8:0:0::/64');
  });

  it('does not invent an address for empty input', () => {
    expect(normalizeAddress('   ')).toBe('unknown');
  });
});

describe('observeDeviceIps', () => {
  it('says nothing below the limit', () => {
    const first = observeDeviceIps({ subscriptionId: 's1', ips: ['198.51.100.7'], now: 0 }, 2);
    expect(first).toMatchObject({ verdict: 'ok', distinct: 1 });

    const second = observeDeviceIps({ subscriptionId: 's1', ips: ['198.51.100.8'], now: MINUTE }, 2);
    expect(second).toMatchObject({ verdict: 'ok', distinct: 2 });
  });

  it('counts an IPv6 /64 rotation as one address', () => {
    observeDeviceIps(
      { subscriptionId: 's1', ips: ['2001:db8:1:2:aaaa::1'], now: 0 },
      1
    );
    const result = observeDeviceIps(
      { subscriptionId: 's1', ips: ['2001:db8:1:2:bbbb::2'], now: MINUTE },
      1
    );
    expect(result).toMatchObject({ verdict: 'ok', distinct: 1 });
  });

  it('notifies first and only suspends after the grace period', () => {
    const at = (now: number) =>
      observeDeviceIps(
        { subscriptionId: 's1', ips: ['198.51.100.1', '198.51.100.2', '198.51.100.3'], now },
        2
      );

    expect(at(0).verdict).toBe('notify');
    expect(at(5 * MINUTE).verdict).toBe('notify');
    expect(at(11 * MINUTE).verdict).toBe('suspend');
  });

  it('forgets addresses outside the window', () => {
    observeDeviceIps(
      { subscriptionId: 's1', ips: ['198.51.100.1', '198.51.100.2', '198.51.100.3'], now: 0 },
      2
    );
    // After the window only the current address remains, so the excess is over.
    const result = observeDeviceIps({ subscriptionId: 's1', ips: ['198.51.100.1'], now: 11 * MINUTE }, 2);
    expect(result).toMatchObject({ verdict: 'ok', distinct: 1 });
  });

  it('resets the grace clock when the device comes back within the limit', () => {
    observeDeviceIps(
      { subscriptionId: 's1', ips: ['198.51.100.1', '198.51.100.2', '198.51.100.3'], now: 0 },
      2
    );
    observeDeviceIps({ subscriptionId: 's1', ips: ['198.51.100.1'], now: 2 * MINUTE }, 2);
    // A fresh excess must serve its own grace period, not resume the old one.
    const result = observeDeviceIps(
      { subscriptionId: 's1', ips: ['198.51.100.1', '198.51.100.2', '198.51.100.3'], now: 9 * MINUTE },
      2
    );
    expect(result.verdict).toBe('notify');
  });

  it('tracks devices independently', () => {
    observeDeviceIps({ subscriptionId: 's1', ips: ['198.51.100.1', '198.51.100.2', '198.51.100.3'], now: 0 }, 2);
    const other = observeDeviceIps({ subscriptionId: 's2', ips: ['198.51.100.1'], now: 0 }, 2);
    expect(other.verdict).toBe('ok');
  });

  it('is inert when the limit is disabled', () => {
    const result = observeDeviceIps(
      { subscriptionId: 's1', ips: ['198.51.100.1', '198.51.100.2', '198.51.100.3'], now: 0 },
      0
    );
    expect(result.verdict).toBe('ok');
  });
});
