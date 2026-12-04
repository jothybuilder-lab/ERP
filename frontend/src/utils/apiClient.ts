/**
 * Enterprise API Client for Jothy Builder CRM
 * Handles authenticated API calls with the signed-in user's Bearer token and HTTP-only credentials.
 */

import { SESSION_EXPIRED_MESSAGE } from './sessionPolicy';

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getApiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE}${cleanEndpoint}`;
}

export function parseTokenRole(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (base64.length % 4) {
        base64 += '=';
      }
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const payload = JSON.parse(jsonPayload);
      return payload.role ? String(payload.role).toUpperCase() : null;
    }
  } catch (err) {
    console.warn('[parseTokenRole] Failed to decode token:', err);
  }
  return null;
}

/**
 * Returns the token of the currently signed-in user, or null.
 *
 * SECURITY: this previously auto-logged-in with hard-coded demo credentials and could swap the
 * session to an ADMIN token, which let a Site Engineer's click silently perform Admin actions
 * (e.g. labour "Disburse" auto-approving records). Tokens now come exclusively from a real sign-in.
 * The `role` parameter is accepted for backward compatibility and ignored.
 */
export async function ensureAuthToken(_role?: 'ADMIN' | 'SITE_ENGINEER'): Promise<string | null> {
  return localStorage.getItem('jb_token');
}

// ---------------------------------------------------------------------------
// Session expiry (HTTP 401) handling
// ---------------------------------------------------------------------------
export const SESSION_EXPIRED_KEY = 'jb_session_expired';
let unauthorizedHandler: (() => void) | null = null;
let sessionEnding = false;

/** AuthContext registers how to log out; apiClient calls it at most once per session. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

/** Re-arm the one-shot guard (called after a successful sign-in). */
export function resetSessionGuard(): void {
  sessionEnding = false;
  sessionStorage.removeItem(SESSION_EXPIRED_KEY);
}

/** Public endpoints where a 401 means "wrong credentials", not "session expired". */
const PUBLIC_ENDPOINT = /^\/api\/auth\/(login|logout|register|forgot-password|reset-password)/;

/**
 * Called for a 401 on a request that carried `tokenUsed`. Ignored when: the endpoint is public, no token was
 * sent, the stored token is no longer that token (user already signed in again), or logout is already running -
 * so concurrent 401s cause exactly one logout and no redirect loop.
 */
export function handleUnauthorized(endpoint: string, tokenUsed: string | null): boolean {
  if (!tokenUsed || PUBLIC_ENDPOINT.test(endpoint.startsWith('/') ? endpoint : `/${endpoint}`)) return false;
  if (localStorage.getItem('jb_token') !== tokenUsed) return false;
  if (sessionEnding) return false;
  sessionEnding = true;
  localStorage.removeItem('jb_token');
  localStorage.removeItem('jb_role');
  sessionStorage.setItem(SESSION_EXPIRED_KEY, SESSION_EXPIRED_MESSAGE);
  unauthorizedHandler?.();
  return true;
}

/** Authorization header for raw `fetch` calls (e.g. file downloads). */
export function authHeaders(): Record<string, string> {
  const token = localStorage.getItem('jb_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  status?: number;
  counts?: {
    total: number;
    critical: number;
    warning: number;
    info: number;
  };
  [key: string]: any;
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  // Always act as the signed-in user. No role switching and no privilege escalation: the backend
  // decides what this user may do, and a 403 is reported back to the UI unchanged.
  const token = await ensureAuthToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const url = getApiUrl(endpoint);
    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (res.status === 401) {
      handleUnauthorized(endpoint, token);
      return {
        success: false,
        error: 'Unauthorized',
        message: 'Your session has expired. Please sign in again.',
        status: 401,
      };
    }

    // A successful API call must return JSON. If the API base URL is wrong (for example VITE_API_URL is
    // unset, so /api hits the static Vercel host, which serves index.html for every path), the body is HTML.
    // Report that explicitly instead of returning an empty object that the UI reads as a silent failure.
    const contentType = res.headers?.get?.('content-type') || '';
    if (res.ok && res.status !== 204 && !contentType.includes('application/json')) {
      return {
        success: false,
        error: 'InvalidApiResponse',
        message:
          `The API returned a non-JSON response from ${API_BASE || 'this site (no VITE_API_URL set)'}. ` +
          'Check that VITE_API_URL points to the Render API.',
        status: res.status,
      };
    }

    const json = await res.json().catch(() => ({} as any));

    if (!res.ok) {
      return {
        success: false,
        error: json.error || 'RequestFailed',
        message: json.message || `HTTP ${res.status}: Request failed.`,
        status: res.status,
      };
    }

    return json;
  } catch (err: any) {
    return {
      success: false,
      error: 'NetworkError',
      message: err.message || 'Unable to connect to ERP server.',
    };
  }
}

/**
 * Downloads a protected file (PDF / Excel) from the API with the signed-in user's token.
 * A plain <a href="/api/..."> cannot be used: it sends no Authorization header and, in production,
 * points at the Vercel origin instead of the Render API.
 */
export async function downloadAuthenticatedFile(endpoint: string, filename: string): Promise<void> {
  const res = await fetch(getApiUrl(endpoint), { headers: authHeaders(), credentials: 'include' });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || `Download failed (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}
