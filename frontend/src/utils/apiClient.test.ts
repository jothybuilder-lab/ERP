import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// apiClient reads the signed-in token from localStorage; provide a minimal in-memory store for node tests.
function installStorage(token: string | null) {
  const store = new Map<string, string>();
  if (token) store.set('jb_token', token);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal('sessionStorage', {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function htmlResponse(status = 200) {
  return new Response('<!doctype html><html></html>', { status, headers: { 'Content-Type': 'text/html' } });
}

describe('apiFetch backend URL and response handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  beforeEach(() => {
    vi.resetModules();
  });

  it('builds the Render URL from VITE_API_URL without a trailing slash', async () => {
    vi.stubEnv('VITE_API_URL', 'https://erp-api.example.test/');
    const mod = await import('./apiClient');
    expect(mod.API_BASE).toBe('https://erp-api.example.test');
    expect(mod.getApiUrl('/api/dashboard/overview')).toBe('https://erp-api.example.test/api/dashboard/overview');
    expect(mod.getApiUrl('api/projects')).toBe('https://erp-api.example.test/api/projects');
  });

  it('never targets the page origin when VITE_API_URL is set (production must not call Vercel)', async () => {
    vi.stubEnv('VITE_API_URL', 'https://erp-api.example.test');
    const mod = await import('./apiClient');
    expect(mod.getApiUrl('/api/dashboard/overview').startsWith('https://erp-api.example.test/')).toBe(true);
  });

  it('sends the Bearer token and returns parsed JSON on success', async () => {
    installStorage('tok-123');
    vi.stubEnv('VITE_API_URL', 'https://erp-api.example.test');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { metrics: {} } }));
    vi.stubGlobal('fetch', fetchMock);
    const mod = await import('./apiClient');

    const res = await mod.apiFetch('/api/dashboard/overview');

    expect(res).toEqual({ success: true, data: { metrics: {} } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://erp-api.example.test/api/dashboard/overview');
    expect(init.headers.Authorization).toBe('Bearer tok-123');
    expect(init.credentials).toBe('include');
  });

  it('reports an HTML 200 response as a misconfigured API base, not as an empty success', async () => {
    installStorage('tok-123');
    vi.stubEnv('VITE_API_URL', '');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(htmlResponse(200)));
    const mod = await import('./apiClient');

    const res = await mod.apiFetch('/api/dashboard/overview');

    expect(res.success).toBe(false);
    expect(res.error).toBe('InvalidApiResponse');
    expect(res.message).toContain('VITE_API_URL');
  });

  it('keeps the backend error message for JSON failures (e.g. the dashboard 500 or 503 bodies)', async () => {
    installStorage('tok-123');
    vi.stubEnv('VITE_API_URL', 'https://erp-api.example.test');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: 'DatabaseSchemaOutdated', message: 'Migration pending.' }, 503)
      )
    );
    const mod = await import('./apiClient');

    const res = await mod.apiFetch('/api/dashboard/overview');

    expect(res).toMatchObject({ success: false, error: 'DatabaseSchemaOutdated', message: 'Migration pending.', status: 503 });
  });

  it('does not mask a non-JSON gateway error page (502) with the misconfiguration message', async () => {
    installStorage('tok-123');
    vi.stubEnv('VITE_API_URL', 'https://erp-api.example.test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(htmlResponse(502)));
    const mod = await import('./apiClient');

    const res = await mod.apiFetch('/api/dashboard/overview');

    expect(res.status).toBe(502);
    expect(res.error).toBe('RequestFailed');
  });

  it('treats a 401 on a protected endpoint as an expired session, as before', async () => {
    installStorage('tok-123');
    vi.stubEnv('VITE_API_URL', 'https://erp-api.example.test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false }, 401)));
    const mod = await import('./apiClient');

    const res = await mod.apiFetch('/api/dashboard/overview');

    expect(res.status).toBe(401);
    expect(res.error).toBe('Unauthorized');
  });
});
