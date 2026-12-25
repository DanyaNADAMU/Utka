import crypto from 'crypto';

/**
 * One-shot hand-off of a generated payload to the Clash converter.
 *
 * `subconverter` fetches the subscription a second time, from loopback, with its
 * own User-Agent. If that second fetch re-entered the normal pipeline it would
 * rotate the UUIDs twice per client poll, record `127.0.0.1` as the device
 * address, and — once UA pinning exists — suspend the device on every request.
 *
 * So the payload is rendered once, parked under an unguessable id for a few
 * seconds, and the converter is pointed at that id instead of at the token.
 */
const TTL_MS = 15_000;

interface Entry {
  payload: string;
  expiresAt: number;
}

const entries = new Map<string, Entry>();

function sweep(now: number): void {
  for (const [id, entry] of entries) {
    if (entry.expiresAt <= now) entries.delete(id);
  }
}

export function putRawPayload(payload: string, now = Date.now()): string {
  sweep(now);
  const id = crypto.randomBytes(16).toString('base64url');
  entries.set(id, { payload, expiresAt: now + TTL_MS });
  return id;
}

/** Consumes the payload: it can be read exactly once, and never after the TTL. */
export function takeRawPayload(id: string, now = Date.now()): string | null {
  const entry = entries.get(id);
  if (!entry) return null;
  entries.delete(id);
  if (entry.expiresAt <= now) return null;
  return entry.payload;
}

export function __resetRawPayloadCacheForTests(): void {
  entries.clear();
}
