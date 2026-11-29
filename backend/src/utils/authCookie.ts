import type { CookieOptions } from 'express';

/** One definition for set AND clear, so the browser always matches and removes the same cookie. */
export const AUTH_COOKIE_NAME = 'token';

export function authCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
}

export const AUTH_COOKIE_MAX_AGE_MS = 24 * 3600 * 1000;
