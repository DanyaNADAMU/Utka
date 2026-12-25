import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptAwgSecret,
  encryptAwgSecret,
  generateAwgKeyPair,
  generateAwgPsk,
  parseEncryptionKey,
} from '@/lib/awgCrypto';

describe('awgCrypto', () => {
  const testKey = crypto.randomBytes(32);

  it('encrypts and decrypts secrets round-trip with AES-256-GCM', () => {
    const secret = generateAwgPsk();
    const enc = encryptAwgSecret(secret, testKey);
    expect(enc.startsWith('v1:')).toBe(true);
    expect(enc).not.toContain(secret);
    expect(decryptAwgSecret(enc, testKey)).toBe(secret);
  });

  it('produces unique ciphertexts for identical plaintext', () => {
    const a = encryptAwgSecret('same-value', testKey);
    const b = encryptAwgSecret('same-value', testKey);
    expect(a).not.toBe(b);
  });

  it('rejects tampered ciphertext and wrong keys', () => {
    const enc = encryptAwgSecret('top-secret', testKey);
    const parts = enc.split(':');
    parts[3] = Buffer.from('corrupted!').toString('base64');
    expect(() => decryptAwgSecret(parts.join(':'), testKey)).toThrow();
    expect(() => decryptAwgSecret(enc, crypto.randomBytes(32))).toThrow();
  });

  it('generates valid 32-byte base64 WireGuard X25519 keypairs and PSKs', () => {
    const kp = generateAwgKeyPair();
    expect(kp.privateKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(kp.publicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(kp.privateKey).not.toBe(kp.publicKey);
    expect(Buffer.from(kp.privateKey, 'base64')).toHaveLength(32);
    expect(Buffer.from(kp.publicKey, 'base64')).toHaveLength(32);
    expect(generateAwgPsk()).toMatch(/^[A-Za-z0-9+/]{43}=$/);
  });

  it('validates AWG_KEY_ENC_KEY length strictly', () => {
    expect(() => parseEncryptionKey('')).toThrow();
    expect(() => parseEncryptionKey(Buffer.from('short').toString('base64'))).toThrow();
    expect(parseEncryptionKey(testKey.toString('base64'))).toHaveLength(32);
  });
});
