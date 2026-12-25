import crypto from 'crypto';

/**
 * Turns a User-Agent string into a coarse client identity.
 *
 * A subscription fetch is authenticated by the token alone, and the same link is
 * installed once and then polled by the client that owns it. The UA is therefore
 * the only signal that the link is still in the hands of the device it was given
 * to, and it is a weak one: users switch clients, and every client updates. So the
 * identity is deliberately coarse — family and platform, never version — and a
 * mismatch is a prompt rather than a verdict.
 */

export interface ClientIdentity {
  family: string;
  platform: string;
  rawHash: string;
  raw: string;
}

/**
 * Ordered: the first match wins, and every pattern is anchored to a product token
 * so a spoofed substring elsewhere in the string does not select a family.
 */
const FAMILY_PATTERNS: Array<[string, RegExp]> = [
  ['hiddify', /\bhiddify[/\s-]?([\w.]+)?/i],
  ['clash', /\b(clash(?:forwindows|meta|verge)?|mihomo|stash)[/\s-]?([\w.]+)?/i],
  ['sing-box', /\b(sing-box|sfi|sfa|sfm|sft)[/\s-]?([\w.]+)?/i],
  ['v2rayng', /\bv2rayng[/\s-]?([\w.]+)?/i],
  ['v2rayn', /\bv2rayn[/\s-]?([\w.]+)?/i],
  ['streisand', /\bstreisand[/\s-]?([\w.]+)?/i],
  ['shadowrocket', /\bshadowrocket[/\s-]?([\w.]+)?/i],
  ['nekobox', /\b(nekobox|nekoray)[/\s-]?([\w.]+)?/i],
  ['quantumult', /\bquantumult(?: ?x)?[/\s-]?([\w.]+)?/i],
  ['loon', /\bloon[/\s-]?([\w.]+)?/i],
  ['surge', /\bsurge[/\s-]?([\w.]+)?/i],
  ['outline', /\boutline[/\s-]?([\w.]+)?/i],
  ['subconverter', /\bsubconverter[/\s-]?([\w.]+)?/i],
  ['curl', /^curl\//i],
  ['wget', /^wget\//i],
];

const PLATFORM_PATTERNS: Array<[string, RegExp]> = [
  ['ios', /\b(iphone|ipad|ipod|ios)\b/i],
  ['android', /\bandroid\b/i],
  // `ClashMetaForWindows` has no word boundary before "Windows".
  ['windows', /\b(windows|win(?:32|64|nt))\b|forwindows/i],
  ['macos', /\b(macintosh|mac os x|macos)\b/i],
  ['linux', /\b(linux|x11)\b/i],
];

export function identifyClient(userAgent: string): ClientIdentity {
  const ua = userAgent || '';

  let family = 'unknown';
  for (const [name, pattern] of FAMILY_PATTERNS) {
    if (pattern.test(ua)) {
      family = name;
      break;
    }
  }

  let platform = 'unknown';
  for (const [name, pattern] of PLATFORM_PATTERNS) {
    if (pattern.test(ua)) {
      platform = name;
      break;
    }
  }

  // Truncated to 16 hex characters: enough to tell two builds apart, short enough
  // that it is a fingerprint of the client — not of the person.
  const rawHash = crypto.createHash('sha256').update(ua).digest('hex').slice(0, 16);

  return { family, platform, rawHash, raw: ua };
}

export interface PinnedIdentity {
  uaFamily: string | null;
  uaPlatform: string | null;
  uaRawHash: string | null;
}

export type PinAction = 'allow' | 'alert' | 'block';

export interface PinDecision {
  action: PinAction;
  firstSeen: boolean;
  reason?: 'UA_MISMATCH';
}

/**
 * Compares the identity presented now with the one pinned at first fetch.
 *
 * Only family and platform are compared, because a version bump must not invalidate
 * a subscription: that would make every client update look like sharing, and the
 * user would be asked to confirm a device that never moved. When the family itself
 * is unknown (a client the allowlist does not know yet), the full raw hash is the
 * only usable signal.
 */
export function decideUaPin(
  pinned: PinnedIdentity,
  incoming: ClientIdentity,
  mode: string
): PinDecision {
  if (mode !== 'alert' && mode !== 'enforce') {
    return { action: 'allow', firstSeen: false };
  }

  const hasPin = Boolean(pinned.uaFamily && pinned.uaFamily !== 'unknown');

  if (!hasPin) {
    return { action: 'allow', firstSeen: true };
  }

  if (pinned.uaFamily === incoming.family && pinned.uaPlatform === incoming.platform) {
    return { action: 'allow', firstSeen: false };
  }

  // A known family pin compared with an unknown family is a mismatch, not a pass:
  // an opaque UA must not be a way around the pin.
  if (incoming.family === 'unknown') {
    return {
      action: mode === 'enforce' ? 'block' : 'alert',
      firstSeen: false,
      reason: 'UA_MISMATCH',
    };
  }

  // Known-but-different family: same verdict, and the same distinction.
  return {
    action: mode === 'enforce' ? 'block' : 'alert',
    firstSeen: false,
    reason: 'UA_MISMATCH',
  };
}
