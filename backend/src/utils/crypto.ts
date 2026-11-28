import argon2 from 'argon2';
import crypto from 'crypto';

const MIN_JWT_SECRET_LENGTH = 32;

/**
 * Returns the JWT signing secret from the environment. There is deliberately NO fallback value:
 * a missing or weak secret must stop the server (see assertJwtSecretConfigured, called at startup)
 * rather than silently signing tokens with a publicly known key.
 */
function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET is missing or shorter than ${MIN_JWT_SECRET_LENGTH} characters. ` +
        'Set a long random value in the environment (e.g. `openssl rand -hex 64`).'
    );
  }
  return secret;
}

/** Fail-fast startup check. Throws if JWT_SECRET is absent/weak. Never logs the secret. */
export function assertJwtSecretConfigured(): void {
  getJwtSecret();
}

export async function hashPassword(plainText: string): Promise<string> {
  return await argon2.hash(plainText);
}

export async function verifyPassword(hash: string, plainText: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainText);
  } catch {
    return false;
  }
}

export interface TokenPayload {
  userId: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'SITE_ENGINEER';
  /** Issued-at (unix seconds). Used to reject tokens issued before the user's last password change. */
  iat?: number;
  exp: number;
}

export function generateToken(payload: Omit<TokenPayload, 'exp'>, expiresInHours = 24): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + expiresInHours * 3600;
  const fullPayload: TokenPayload = { ...payload, iat, exp };
  
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${body}`)
    .digest('base64url');

  return `${header}.${body}.${signature}`;
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;
    const expectedSignature = crypto
      .createHmac('sha256', getJwtSecret())
      .update(`${header}.${body}`)
      .digest('base64url');

    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
      return null;
    }

    const payload: TokenPayload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      return null; // Expired
    }

    return payload;
  } catch {
    return null;
  }
}

