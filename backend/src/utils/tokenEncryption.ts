import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const ENVELOPE_VERSION = 'v1';
const AAD = Buffer.from('jothy-builder-erp:google-drive-token:v1', 'utf8');

export class TokenEncryptionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenEncryptionConfigError';
  }
}

export class TokenDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenDecryptionError';
  }
}

/**
 * Parses a dedicated 256-bit (32-byte) key from GOOGLE_TOKEN_ENCRYPTION_KEY.
 * Accepts either a 64-character hex string or standard/url-safe base64 encoding 32 bytes.
 */
export function parseEncryptionKey(rawKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY): Buffer {
  const trimmed = (rawKey || '').trim();
  if (!trimmed) {
    throw new TokenEncryptionConfigError(
      'GOOGLE_TOKEN_ENCRYPTION_KEY is not configured. Provide a 32-byte hex (64 chars) or base64 key.'
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  // Try strict base64 / base64url decoding to exactly 32 bytes
  const normalizedB64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  if (/^[A-Za-z0-9+/=]+$/.test(normalizedB64) && normalizedB64.length >= 43 && normalizedB64.length <= 48) {
    const buf = Buffer.from(normalizedB64, 'base64');
    if (buf.length === KEY_BYTES) {
      return buf;
    }
  }

  throw new TokenEncryptionConfigError(
    'GOOGLE_TOKEN_ENCRYPTION_KEY must represent exactly 32 bytes (64 hex characters or 44-char base64).'
  );
}

export function isEncryptionKeyConfigured(): boolean {
  try {
    parseEncryptionKey();
    return true;
  } catch {
    return false;
  }
}

/** Encrypts a sensitive token using AES-256-GCM with a unique CSPRNG IV and authenticated AAD. */
export function encryptTokenSecret(plaintext: string, rawKey?: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt an empty token.');
  }
  const key = parseEncryptionKey(rawKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENVELOPE_VERSION}.${iv.toString('base64url')}.${authTag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

/** Decrypts and authenticates an AES-256-GCM token envelope produced by encryptTokenSecret. */
export function decryptTokenSecret(envelope: string, rawKey?: string): string {
  const parts = (envelope || '').split('.');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    throw new TokenDecryptionError('Stored token format is invalid or unsupported.');
  }

  const [, ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES || ciphertext.length === 0) {
    throw new TokenDecryptionError('Stored token envelope has invalid cryptographic parameters.');
  }

  const key = parseEncryptionKey(rawKey);
  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(authTag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    throw new TokenDecryptionError('Failed to decrypt Google Drive credentials. Verify GOOGLE_TOKEN_ENCRYPTION_KEY.');
  }
}
