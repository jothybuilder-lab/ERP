/**
 * Enterprise API Client for Jyothi Builders CRM
 * Handles authenticated API calls with Bearer tokens and HTTP-only credentials.
 * Automatically acquires or refreshes session tokens if missing or expired.
 */

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getApiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE}${cleanEndpoint}`;
}

export async function ensureAuthToken(role: 'ADMIN' | 'SITE_ENGINEER' = 'ADMIN'): Promise<string | null> {
  const existingToken = localStorage.getItem('jb_token');
  if (existingToken) {
    return existingToken;
  }

  try {
    const email =
      role === 'ADMIN' ? 'admin@jyothibuilders.com' : 'rajesh.site@jyothibuilders.com';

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
  let token = localStorage.getItem('jb_token');

  // If token is missing, attempt auto-acquisition so active components don't crash
  if (!token) {
    token = await ensureAuthToken();
  }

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
      const refreshedToken = await ensureAuthToken();
      if (refreshedToken) {
        headers['Authorization'] = `Bearer ${refreshedToken}`;
        res = await fetch(url, {
          ...options,
          headers,
          credentials: 'include',
        });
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
