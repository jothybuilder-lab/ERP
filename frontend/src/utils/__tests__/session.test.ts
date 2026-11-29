import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyFailure,
  decodeTokenClaims,
  isTokenExpired,
  restoreStoredSession,
  SESSION_EXPIRED_MESSAGE,
} from '../sessionPolicy';

// --- minimal browser storage / fetch stubs (tests run in a plain node environment) ---
class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const local = new MemoryStorage();
const session = new MemoryStorage();
vi.stubGlobal('localStorage', local);
vi.stubGlobal('sessionStorage', session);

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const makeToken = (claims: object) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.sig`;
const nowSec = () => Math.floor(Date.now() / 1000);
const validToken = () =>
  makeToken({ userId: 'u1', email: 'eng@example.com', fullName: 'Eng One', role: 'SITE_ENGINEER', exp: nowSec() + 3600 });
const noSleep = async () => undefined;

describe('classifyFailure', () => {
  it('treats only HTTP 401 as an invalid session', () => {
    expect(classifyFailure(401)).toBe('invalid-session');
    for (const s of [null, 0, 408, 429, 500, 502, 503, 504]) expect(classifyFailure(s)).toBe('temporary');
  });
});

describe('restoreStoredSession (start-up session restore)', () => {
  const serverUser = { id: 'u1', email: 'eng@example.com', fullName: 'Eng One', role: 'SITE_ENGINEER' as const };

  it('returns none when no token is stored', async () => {
    expect((await restoreStoredSession({ token: null, fetchMe: vi.fn(), sleep: noSleep })).kind).toBe('none');
  });

  it('restores the user when the server confirms the session', async () => {
    const out = await restoreStoredSession({ token: validToken(), fetchMe: async () => ({ status: 200, user: serverUser }), sleep: noSleep });
    expect(out).toEqual({ kind: 'user', user: serverUser });
  });

  it('HTTP 401 clears the session', async () => {
    const out = await restoreStoredSession({ token: validToken(), fetchMe: async () => ({ status: 401 }), sleep: noSleep });
    expect(out.kind).toBe('cleared');
  });

  it('an already-expired token is cleared without calling the server', async () => {
    const fetchMe = vi.fn();
    const expired = makeToken({ userId: 'u1', email: 'e@x.com', role: 'ADMIN', exp: nowSec() - 10 });
    expect((await restoreStoredSession({ token: expired, fetchMe, sleep: noSleep })).kind).toBe('cleared');
    expect(fetchMe).not.toHaveBeenCalled();
  });

  it.each([
    ['network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['timeout', () => Promise.reject(Object.assign(new Error('timeout'), { name: 'AbortError' }))],
    ['HTTP 500', async () => ({ status: 500 })],
    ['HTTP 503 (Render cold start)', async () => ({ status: 503 })],
    ['HTTP 502 (gateway while waking)', async () => ({ status: 502 })],
  ])('%s keeps the stored token and the user stays signed in', async (_name, fetchMe) => {
    const out = await restoreStoredSession({ token: validToken(), fetchMe: fetchMe as any, sleep: noSleep });
    expect(out.kind).toBe('provisional');
    expect((out as any).user.role).toBe('SITE_ENGINEER');
  });

  it('recovers when the server wakes up during the retries', async () => {
    const fetchMe = vi.fn()
      .mockResolvedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ status: 200, user: serverUser });
    const out = await restoreStoredSession({ token: validToken(), fetchMe, sleep: noSleep });
    expect(out.kind).toBe('user');
    expect(fetchMe).toHaveBeenCalledTimes(2);
  });

  it('a 401 after a temporary failure still ends the session', async () => {
    const fetchMe = vi.fn().mockResolvedValueOnce({ status: 500 }).mockResolvedValueOnce({ status: 401 });
    expect((await restoreStoredSession({ token: validToken(), fetchMe, sleep: noSleep })).kind).toBe('cleared');
  });
});

describe('token helpers', () => {
  it('decodes claims and detects expiry', () => {
    const t = makeToken({ userId: 'a', exp: 100 });
    expect(decodeTokenClaims(t)?.userId).toBe('a');
    expect(isTokenExpired(decodeTokenClaims(t), 101_000)).toBe(true);
    expect(isTokenExpired(decodeTokenClaims(t), 99_000)).toBe(false);
    expect(decodeTokenClaims('garbage')).toBeNull();
  });
});

describe('apiFetch 401 handling', () => {
  const jsonResponse = (status: number, body: object = {}) =>
    ({ status, ok: status >= 200 && status < 300, json: async () => body }) as unknown as Response;

  beforeEach(() => {
    local.clear();
    session.clear();
    vi.resetModules();
  });

  const load = async () => {
    const api = await import('../apiClient');
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);
    api.resetSessionGuard();
    return { api, onUnauthorized };
  };

  it('a genuine 401 on an authenticated request logs out exactly once, even with parallel 401s', async () => {
    const { api, onUnauthorized } = await load();
    local.setItem('jb_token', 'tok-1');
    local.setItem('jb_role', 'ADMIN');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401)));

    const results = await Promise.all([api.apiFetch('/api/projects'), api.apiFetch('/api/expenses'), api.apiFetch('/api/labour')]);

    expect(results.every((r) => r.status === 401)).toBe(true);
    expect(onUnauthorized).toHaveBeenCalledTimes(1); // no repeated logout => no redirect loop
    expect(local.getItem('jb_token')).toBeNull();
    expect(session.getItem(api.SESSION_EXPIRED_KEY)).toBe(SESSION_EXPIRED_MESSAGE);
  });

  it('401s that arrive after the session already ended do not trigger another logout', async () => {
    const { api, onUnauthorized } = await load();
    local.setItem('jb_token', 'tok-1');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401)));
    await api.apiFetch('/api/projects');
    await api.apiFetch('/api/projects'); // token already removed -> ignored
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('HTTP 500 and network errors never log the user out', async () => {
    const { api, onUnauthorized } = await load();
    local.setItem('jb_token', 'tok-1');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, { message: 'boom' })));
    const r1 = await api.apiFetch('/api/projects');
    expect(r1.success).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const r2 = await api.apiFetch('/api/projects');
    expect(r2.error).toBe('NetworkError');
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(local.getItem('jb_token')).toBe('tok-1');
  });

  it('a 401 from the login endpoint (wrong password) is NOT a session expiry', async () => {
    const { api, onUnauthorized } = await load();
    local.setItem('jb_token', 'tok-1');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401)));
    await api.apiFetch('/api/auth/login', { method: 'POST' });
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(local.getItem('jb_token')).toBe('tok-1');
  });

  it('a stale 401 for an old token does not log out a user who has since signed in again', async () => {
    const { api, onUnauthorized } = await load();
    local.setItem('jb_token', 'old');
    vi.stubGlobal('fetch', vi.fn(async () => {
      local.setItem('jb_token', 'new'); // user signs in again while the request is in flight
      return jsonResponse(401);
    }));
    await api.apiFetch('/api/projects');
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(local.getItem('jb_token')).toBe('new');
  });

  it('requests without a token (public usage) never trigger logout', async () => {
    const { api, onUnauthorized } = await load();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401)));
    await api.apiFetch('/api/public-thing');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
