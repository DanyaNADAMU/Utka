/**
 * Concurrent-address tracking for active devices.
 *
 * The identity provider says who may hold a device; it cannot say how many
 * networks that device is talking from. Xray can: with `statsUserOnline` enabled
 * it reports the distinct addresses currently bound to a user's session, and this
 * module turns those snapshots into a single honest verdict.
 *
 * The verdict is intentionally slow. Roaming between Wi-Fi and LTE is not sharing,
 * and a client that reconnects can briefly appear twice — so a device is notified
 * first, and only suspended if the excess persists past the grace period. Nothing
 * here touches LEGACY subscriptions.
 */

export const DEFAULT_WINDOW_MS = 10 * 60_000;
export const DEFAULT_GRACE_MS = 10 * 60_000;

export interface IpObservation {
  /** Device (subscription) id. */
  subscriptionId: string;
  /** Addresses reported by Xray, already normalised. */
  ips: string[];
  now?: number;
}

export type IpVerdict = 'ok' | 'notify' | 'suspend';

interface DeviceTrack {
  /** ip → last time it was reported. */
  seen: Map<string, number>;
  violationSince: number | null;
}

const tracks = new Map<string, DeviceTrack>();
const MAX_TRACKED = 20_000;

/**
 * Collapses every address inside one IPv6 /64 to a single key.
 *
 * A residential IPv6 subscriber routinely gets a whole /64 and rotates the host
 * part per connection. Counting full addresses would flag every one of those
 * users on their first reconnect; /64 is the smallest unit that survives it.
 */
export function normalizeAddress(address: string): string {
  const value = address.trim();
  if (!value) return 'unknown';
  if (!value.includes(':')) return value; // IPv4, or already normalised

  // Strip an optional port from a bracketed or bare IPv6 literal.
  // Only a bracketed literal carries an unambiguous port. A bare IPv6 address
  // ending in a decimal group is an address, not host:port.
  const withoutPort = value.startsWith('[') ? value.slice(1, value.indexOf(']')) : value;

  const groups = expandIpv6(withoutPort);
  if (!groups) return withoutPort.toLowerCase();
  return groups.slice(0, 4).join(':') + '::/64';
}

/** Expands a compressed IPv6 literal to eight groups, or null if malformed. */
function expandIpv6(value: string): string[] | null {
  const lower = value.toLowerCase();
  if (!lower.includes(':')) return null;

  const [head, tail] = lower.split('::');
  const headGroups = head ? head.split(':').filter(Boolean) : [];
  const tailGroups = tail ? tail.split(':').filter(Boolean) : [];

  if (head === undefined) return null;

  if (tail === undefined) {
    return headGroups.length === 8 ? headGroups : null;
  }

  const missing = 8 - headGroups.length - tailGroups.length;
  if (missing < 1) return null;

  return [...headGroups, ...Array<string>(missing).fill('0'), ...tailGroups];
}

function track(subscriptionId: string): DeviceTrack {
  let entry = tracks.get(subscriptionId);
  if (!entry) {
    if (tracks.size >= MAX_TRACKED) {
      const oldest = tracks.keys().next().value;
      if (oldest !== undefined) tracks.delete(oldest);
    }
    entry = { seen: new Map(), violationSince: null };
    tracks.set(subscriptionId, entry);
  }
  return entry;
}

/**
 * Records a snapshot and answers what, if anything, should happen.
 *
 * `notify` is returned once when the excess starts, and every snapshot keeps
 * returning it while the excess persists — a missed webhook must not turn into a
 * silent suspension later. `suspend` is returned only after the grace period.
 */
export function observeDeviceIps(
  params: IpObservation,
  limit: number,
  options: { windowMs?: number; graceMs?: number } = {}
): { verdict: IpVerdict; distinct: number } {
  const now = params.now ?? Date.now();
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS;

  const entry = track(params.subscriptionId);

  for (const raw of params.ips) {
    const key = normalizeAddress(raw);
    if (key !== 'unknown') entry.seen.set(key, now);
  }
  for (const [ip, seenAt] of entry.seen) {
    if (now - seenAt > windowMs) entry.seen.delete(ip);
  }

  const distinct = entry.seen.size;

  if (limit <= 0 || distinct <= limit) {
    entry.violationSince = null;
    return { verdict: 'ok', distinct };
  }

  if (entry.violationSince === null) {
    entry.violationSince = now;
    return { verdict: 'notify', distinct };
  }

  if (now - entry.violationSince >= graceMs) {
    return { verdict: 'suspend', distinct };
  }

  return { verdict: 'notify', distinct };
}

export function __resetDeviceSessionsForTests(): void {
  tracks.clear();
}
