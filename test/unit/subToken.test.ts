import { describe, it, expect } from 'vitest';
import { BIP39_ENGLISH } from '@/lib/bip39English';
import {
  SUB_TOKEN_WORD_COUNT,
  expandSubTokenAbbreviation,
  formatSubToken,
  generateSubToken,
  isCanonicalSubToken,
  subTokenKey,
  subTokenLookupKeys,
} from '@/lib/subToken';

describe('BIP39 wordlist', () => {
  it('contains exactly 2048 unique lowercase words', () => {
    expect(BIP39_ENGLISH).toHaveLength(2048);
    expect(new Set(BIP39_ENGLISH).size).toBe(2048);
    expect(BIP39_ENGLISH.every((w) => /^[a-z]+$/.test(w))).toBe(true);
  });

  it('gives every word a unique four-letter prefix', () => {
    // The abbreviation expansion below depends on this promise from BIP39; if a
    // future list ever broke it, expansion would silently pick the wrong word.
    const prefixes = BIP39_ENGLISH.map((w) => w.slice(0, 4));
    expect(new Set(prefixes).size).toBe(2048);
  });
});

describe('generateSubToken', () => {
  it('produces six words in canonical form', () => {
    for (let i = 0; i < 200; i += 1) {
      const token = generateSubToken();
      expect(token.split('-')).toHaveLength(SUB_TOKEN_WORD_COUNT);
      expect(isCanonicalSubToken(token)).toBe(true);
    }
  });

  it('does not repeat across calls', () => {
    const seen = new Set(Array.from({ length: 500 }, () => generateSubToken()));
    expect(seen.size).toBe(500);
  });
});

describe('subTokenKey', () => {
  const canonical = 'river-cancel-zebra-hazard-ocean-timber';
  const key = 'rivercancelzebrahazardoceantimber';

  it('drops every separator variant to the same key', () => {
    for (const variant of [
      canonical,
      'River-Cancel-Zebra-Hazard-Ocean-Timber',
      'river cancel zebra hazard ocean timber',
      'river_cancelzebra.hazard,ocean\ntimber',
      '  river--cancel-zebra-hazard-ocean-timber  ',
      'rivercancelzebrahazardoceantimber',
      'river%2Dcancel%2Dzebra%2Dhazard%2Docean%2Dtimber',
    ]) {
      expect(subTokenKey(variant)).toBe(key);
    }
  });

  it('strips zero-width characters and control characters', () => {
    expect(subTokenKey('river\u200bcancel\u0000zebra-hazard-ocean-timber')).toBe(key);
  });

  it('folds Cyrillic and Greek look-alikes onto Latin', () => {
    // "river" typed with a Cyrillic і, "cancel" with a Cyrillic е, "hazard"
    // with a Cyrillic а: the result must still resolve to the same row.
    expect(subTokenKey('rіver-cancеl-zebra-hаzard-ocean-timber')).toBe(key);
  });

  it('returns an empty key when nothing letter-like survives', () => {
    expect(subTokenKey('---')).toBe('');
    expect(subTokenKey('')).toBe('');
  });
});

describe('expandSubTokenAbbreviation', () => {
  it('expands four-letter prefixes to whole words', () => {
    expect(expandSubTokenAbbreviation('rive-canc-zebr-haza-ocea-timb')).toBe(
      'river-cancel-zebra-hazard-ocean-timber'
    );
  });

  it('accepts a mixture of whole words and abbreviations', () => {
    expect(expandSubTokenAbbreviation('river-cancel-zebra-hazard-ocean-timber')).toBe(
      'river-cancel-zebra-hazard-ocean-timber'
    );
  });

  it('refuses parts shorter than four letters unless they are whole words', () => {
    // "riv" is not a word and BIP39 only guarantees uniqueness from four letters.
    expect(expandSubTokenAbbreviation('riv-cancel-zebra-hazard-ocean-timber')).toBeNull();
  });

  it('refuses input that is not made of known words', () => {
    expect(expandSubTokenAbbreviation('river-cancel-zebra-hazard-ocean-nonsense')).toBeNull();
    expect(expandSubTokenAbbreviation('rivercancelzebrahazardoceantimber')).toBeNull();
  });
});

describe('subTokenLookupKeys', () => {
  it('offers the direct key first, then the abbreviation expansion', () => {
    const keys = subTokenLookupKeys('rive-canc-zebr-haza-ocea-timb');
    expect(keys).toEqual(['rivecanczebrhazaoceatimb', 'rivercancelzebrahazardoceantimber']);
  });

  it('deduplicates when the value is already canonical', () => {
    const keys = subTokenLookupKeys('river-cancel-zebra-hazard-ocean-timber');
    expect(keys).toEqual(['rivercancelzebrahazardoceantimber']);
  });

  it('returns nothing for an unusable value', () => {
    expect(subTokenLookupKeys('---')).toEqual([]);
  });
});

describe('isCanonicalSubToken', () => {
  it('rejects wrong word counts and unknown words', () => {
    expect(isCanonicalSubToken(formatSubToken(['river', 'cancel', 'zebra']))).toBe(false);
    expect(isCanonicalSubToken('river-cancel-zebra-hazard-ocean-nope')).toBe(false);
    expect(isCanonicalSubToken('river-cancel-zebra-hazard-ocean-timber')).toBe(true);
  });
});
