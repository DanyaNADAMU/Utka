import crypto from 'crypto';
import { BIP39_ENGLISH } from '@/lib/bip39English';

/**
 * Subscription tokens are six BIP39 words joined by hyphens.
 *
 * Six words carry 66 bits. That is not chosen to survive an offline attack on a
 * leaked hash — tokens are stored in a form the panel must be able to display,
 * so a database dump hands out working links regardless of length. It is chosen
 * because it makes online guessing hopeless while staying short enough to read
 * over the phone and to dictate, and because six words do not look like a
 * twelve-word wallet seed, which keeps clipboard-stealing wallet malware and
 * confused users out of the picture.
 */
export const SUB_TOKEN_WORD_COUNT = 6;

/** Alphabet a normalised token is reduced to, and the only thing looked up. */
const TOKEN_KEY_PATTERN = /[^a-z]/g;

/**
 * Latin look-alikes typed on a Cyrillic or Greek keyboard layout.
 *
 * This rescues a token that was retyped or OCR'd into the wrong script; it is
 * not a general transliterator. A user who types a whole word on the wrong
 * layout produces different letters entirely, and no mapping can recover that.
 */
const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c',
  т: 't', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w',
  // Greek
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't',
  υ: 'u', χ: 'x',
};

function foldHomoglyphs(input: string): string {
  const decoded = decodePercent(input);
  let out = '';
  for (const char of decoded.normalize('NFC')) {
    const lower = char.toLowerCase();
    const mapped = HOMOGLYPHS[lower];
    out += mapped ? mapped : lower;
  }
  return out;
}

/**
 * Decodes percent escapes when the value still carries them.
 *
 * The HTTP layer normally hands us a decoded path, but a token can arrive
 * double-encoded or from a source that escaped it, and `%2D` must not survive as
 * a stray `d`. Malformed escapes are left alone rather than throwing.
 */
function decodePercent(input: string): string {
  if (!input.includes('%')) return input;
  try {
    return decodeURIComponent(input);
  } catch {
    return input;
  }
}

/**
 * The lookup key: the token reduced to lowercase letters only.
 *
 * Everything else — hyphens, spaces, commas, underscores, URL encoding leftovers,
 * zero-width characters — disappears here, which is what makes every separator
 * variant of the same token resolve to the same row without parsing word
 * boundaries.
 */
export function subTokenKey(input: string): string {
  return foldHomoglyphs(input).replace(TOKEN_KEY_PATTERN, '');
}

/** The canonical display form of a word sequence: lowercase, hyphen joined. */
export function formatSubToken(words: readonly string[]): string {
  return words.map((w) => w.toLowerCase()).join('-');
}

/** Generates a new token. Uses the CSPRNG: never a human-chosen word sequence. */
export function generateSubToken(): string {
  const words: string[] = [];
  for (let i = 0; i < SUB_TOKEN_WORD_COUNT; i += 1) {
    words.push(BIP39_ENGLISH[crypto.randomInt(0, BIP39_ENGLISH.length)]);
  }
  return formatSubToken(words);
}

const WORD_SET = new Set<string>(BIP39_ENGLISH);
const PREFIX_LENGTH = 4;

/**
 * BIP39 guarantees that the first four letters of every word are unique, which
 * is what makes an abbreviation unambiguous. Verified for the vendored list by
 * a unit test rather than taken on faith.
 */
const PREFIX_INDEX: Map<string, string> = (() => {
  const index = new Map<string, string>();
  for (const word of BIP39_ENGLISH) {
    index.set(word.slice(0, PREFIX_LENGTH), word);
  }
  return index;
})();

function expandPart(part: string): string | null {
  if (WORD_SET.has(part)) return part;
  if (part.length < PREFIX_LENGTH) return null;
  return PREFIX_INDEX.get(part.slice(0, PREFIX_LENGTH)) ?? null;
}

/**
 * Expands a typed abbreviation back into whole words, or returns null.
 *
 * Only parts of at least four characters are expanded; anything shorter must be a
 * whole word, because uniqueness starts at four letters. `act` could mean
 * `action` or `actor`, so it is left to fail rather than guessing.
 */
export function expandSubTokenAbbreviation(input: string): string | null {
  const parts = foldHomoglyphs(input)
    .split(/[^a-z]+/)
    .filter(Boolean);

  if (parts.length < 2) return null;

  const words: string[] = [];
  for (const part of parts) {
    const word = expandPart(part);
    if (!word) return null;
    words.push(word);
  }
  return formatSubToken(words);
}

/**
 * All lookup keys to try for one path segment, most specific first.
 *
 * The caller tries them against `Subscription.tokenKey` and only then falls back
 * to the legacy exact-token column. Returning a list rather than doing the lookup
 * keeps this module free of database imports so it stays trivially testable.
 */
export function subTokenLookupKeys(input: string): string[] {
  const keys: string[] = [];
  const direct = subTokenKey(input);
  if (direct) keys.push(direct);

  const expanded = expandSubTokenAbbreviation(input);
  if (expanded) {
    const expandedKey = subTokenKey(expanded);
    if (expandedKey && !keys.includes(expandedKey)) keys.push(expandedKey);
  }

  return keys;
}

/** True when the value is a well-formed six-word token in canonical form. */
export function isCanonicalSubToken(input: string): boolean {
  const parts = input.split('-');
  return parts.length === SUB_TOKEN_WORD_COUNT && parts.every((p) => WORD_SET.has(p));
}
