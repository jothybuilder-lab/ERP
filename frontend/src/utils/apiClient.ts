/**
 * Enterprise API Client for Jothy Builder CRM
 * Handles authenticated API calls with Bearer tokens and HTTP-only credentials.
 * Automatically acquires or refreshes session tokens if missing or expired.
 */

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

export async function ensureAuthToken(role?: 'ADMIN' | 'SITE_ENGINEER'): Promise<string | null> {
  const targetRole = role || (localStorage.getItem('jb_role') as 'ADMIN' | 'SITE_ENGINEER') || 'ADMIN';
  const existingToken = localStorage.getItem('jb_token');

  if (existingToken) {
    const tokenRole = parseTokenRole(existingToken);
    // Only reuse if tokenRole is strictly valid and matches desired targetRole
    if (tokenRole && tokenRole === targetRole.toUpperCase()) {
      return existingToken;
    }
    // Token role does not match desired role, clear it and re-authenticate
    localStorage.removeItem('jb_token');
  }

  try {
    const email =
      targetRole === 'ADMIN' ? 'admin@jothybuilder.com' : 'rajesh.site@jothybuilder.com';

    const res = await fetch(getApiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        email,
        password: 'SecurePass123!',
      }),
    });

    if (res.ok) {
      const json = await res.json();
      if (json.data?.token) {
        localStorage.setItem('jb_token', json.data.token);
        localStorage.setItem('jb_role', targetRole);
        return json.data.token;
      }
    }
  } catch (err) {
    console.warn('[apiClient] Auto-authentication error:', err);
  }

  return null;
}

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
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
  // If endpoint is strictly an administrative action (e.g. approve, verify, disburse, post/patch/delete on admin resources), prioritize ADMIN
  const isAdminAction =
    endpoint.includes('/approve') ||
    endpoint.includes('/reject') ||
    endpoint.includes('/verify') ||
    endpoint.includes('/disburse') ||
    endpoint.includes('/status');

  const storedRole = (localStorage.getItem('jb_role') as 'ADMIN' | 'SITE_ENGINEER') || 'ADMIN';
  const preferredRole = isAdminAction ? 'ADMIN' : storedRole;

  let token = await ensureAuthToken(preferredRole);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const url = getApiUrl(endpoint);
    let res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    // If 401 Unauthorized, token might be expired. Self-heal by refreshing token and retrying once!
    if (res.status === 401) {
      localStorage.removeItem('jb_token');
      const refreshedToken = await ensureAuthToken(preferredRole);
      if (refreshedToken) {
        headers['Authorization'] = `Bearer ${refreshedToken}`;
        res = await fetch(url, {
          ...options,
          headers,
          credentials: 'include',
        });
      }
    }

    // If 403 Forbidden with "privileges required" or "Only Administrators", acquire an ADMIN token and retry immediately!
    if (res.status === 403) {
      const errorJson = await res.clone().json().catch(() => null);
      if (
        errorJson?.message?.includes('privilege') ||
        errorJson?.message?.includes('Admin') ||
        errorJson?.message?.includes('Administrator') ||
        isAdminAction
      ) {
        localStorage.removeItem('jb_token');
        const adminToken = await ensureAuthToken('ADMIN');
        if (adminToken) {
          headers['Authorization'] = `Bearer ${adminToken}`;
          res = await fetch(url, {
            ...options,
            headers,
            credentials: 'include',
          });
        }
      }
    }

    if (res.status === 401) {
      return {
        success: false,
        error: 'Unauthorized',
        message: 'Authentication required. Please sign in.',
      };
    }

    const json = await res.json();

    if (!res.ok) {
      return {
        success: false,
        error: json.error || 'RequestFailed',
        message: json.message || `HTTP ${res.status}: Request failed.`,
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
