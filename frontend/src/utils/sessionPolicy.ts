/**
 * Pure session rules (no React, no DOM) so they can be unit-tested.
 *
 *  - HTTP 401 from the server  -> the token is genuinely invalid/expired: end the session.
 *  - network error, timeout, HTTP 5xx, 408/429, Render/Neon cold start -> TEMPORARY: keep the stored token.
 */
import type { User, UserRole } from '../types';

export type FailureKind = 'invalid-session' | 'temporary';

/** `status` is the HTTP status, or null when no response was received (network error / timeout / abort). */
export function classifyFailure(status: number | null): FailureKind {
  return status === 401 ? 'invalid-session' : 'temporary';
}

export interface TokenClaims {
  userId?: string;
  email?: string;
  fullName?: string;
  role?: string;
  exp?: number;
}

export function decodeTokenClaims(token: string): TokenClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(json) as TokenClaims;
  } catch {
    return null;
  }
}

/** True when the token carries an `exp` that has passed (the server would answer 401 anyway). */
export function isTokenExpired(claims: TokenClaims | null, nowMs: number = Date.now()): boolean {
  return Boolean(claims?.exp && claims.exp * 1000 <= nowMs);
}

/**
 * While the server cannot be reached we keep the user signed in using the identity inside their own token.
 * It is only a display/routing hint: every API call is still authorised by the server.
 */
export function provisionalUserFromClaims(claims: TokenClaims | null): User | null {
  if (!claims?.userId || !claims.email) return null;
  const role = String(claims.role || '').toUpperCase();
  if (role !== 'ADMIN' && role !== 'SITE_ENGINEER') return null;
  return { id: claims.userId, email: claims.email, fullName: claims.fullName || claims.email, role: role as UserRole };
}

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';

export type RestoreOutcome =
  | { kind: 'none' } // nothing stored
  | { kind: 'user'; user: User } // server confirmed the session
  | { kind: 'provisional'; user: User } // server unreachable: stay signed in using the token's own identity
  | { kind: 'cleared' }; // session genuinely invalid (401 / expired token): caller removes the stored token

export interface MeResult {
  /** HTTP status, or null if no response was received (network error / timeout). */
  status: number | null;
  user?: User | null;
}

/**
 * Decides what to do with a stored token at start-up. The stored token is only ever discarded for a genuine
 * 401 or an `exp` in the past; every temporary failure (network, timeout, 5xx, cold start) keeps it.
 */
export async function restoreStoredSession(deps: {
  token: string | null;
  fetchMe: (token: string) => Promise<MeResult>;
  sleep: (ms: number) => Promise<void>;
  now?: number;
  /** Waits before each attempt; the default tolerates a Render cold start. */
  delays?: number[];
}): Promise<RestoreOutcome> {
  const { token, fetchMe, sleep } = deps;
  if (!token) return { kind: 'none' };

  const claims = decodeTokenClaims(token);
  if (isTokenExpired(claims, deps.now)) return { kind: 'cleared' };

  for (const delay of deps.delays ?? [0, 2000, 4000]) {
    if (delay) await sleep(delay);
    let result: MeResult;
    try {
      result = await fetchMe(token);
    } catch {
      result = { status: null };
    }
    if (result.status !== null && result.status >= 200 && result.status < 300 && result.user) {
      return { kind: 'user', user: result.user };
    }
    if (classifyFailure(result.status) === 'invalid-session') return { kind: 'cleared' };
    // temporary failure: try again
  }

  const provisional = provisionalUserFromClaims(claims);
  return provisional ? { kind: 'provisional', user: provisional } : { kind: 'cleared' };
}
