import crypto from 'crypto';

/**
 * Cryptographic primitives for Variant C AmneziaWG client key management.
 *
 * Client private keys and PSKs are encrypted at rest with AES-256-GCM using
 * `AWG_KEY_ENC_KEY` (32 random bytes, base64, supplied via env / VaultWarden —
 * never stored in PostgreSQL). A DB dump alone cannot recover private keys.
 *
 * WireGuard / AmneziaWG X25519 keys are raw 32-byte little-endian scalars
 * encoded as standard base64 (44 chars).
 */

const VERSION_PREFIX = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;

// RFC 8410 DER prefixes for raw 32-byte X25519 keys.
const X25519_PKCS8_PREFIX_LEN = 16;
const X25519_SPKI_PREFIX_LEN = 12;

export function parseEncryptionKey(raw = process.env.AWG_KEY_ENC_KEY): Buffer {
  if (!raw || raw.trim().length === 0) {
    throw new Error('AWG_KEY_ENC_KEY is not configured');
  }
  const key = Buffer.from(raw.trim(), 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(`AWG_KEY_ENC_KEY must decode to ${KEY_BYTES} bytes (got ${key.length})`);
  }
  return key;
}

export function isAwgCryptoConfigured(): boolean {
  try {
    parseEncryptionKey();
    return true;
  } catch {
    return false;
  }
}

export function encryptAwgSecret(plaintext: string, key?: Buffer): string {
  const k = key ?? parseEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION_PREFIX}:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

export function decryptAwgSecret(encoded: string, key?: Buffer): string {
  const k = key ?? parseEncryptionKey();
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Invalid encrypted AWG secret envelope');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ct = Buffer.from(ctB64, 'base64');
  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw new Error('Invalid AES-256-GCM parameter length');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export interface AwgKeyPair {
  privateKey: string;
  publicKey: string;
}

export function generateAwgKeyPair(): AwgKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' });
  const pubDer = publicKey.export({ format: 'der', type: 'spki' });
  const privRaw = privDer.subarray(X25519_PKCS8_PREFIX_LEN);
  const pubRaw = pubDer.subarray(X25519_SPKI_PREFIX_LEN);
  if (privRaw.length !== KEY_BYTES || pubRaw.length !== KEY_BYTES) {
    throw new Error('Unexpected X25519 key length');
  }
  return {
    privateKey: privRaw.toString('base64'),
    publicKey: pubRaw.toString('base64'),
  };
}

export function generateAwgPsk(): string {
  return crypto.randomBytes(KEY_BYTES).toString('base64');
}
