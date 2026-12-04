import { describe, it, expect, vi } from 'vitest';
// Raw text of the real worker file (Vite ?raw import; avoids Node typings in the app's tsconfig).
import swSource from '../public/sw.js?raw';

/**
 * Regression tests for public/sw.js. The worker is loaded for real (not re-implemented) with a fake
 * ServiceWorker global, then its fetch listener is invoked with synthetic events.
 */
function loadServiceWorker() {
  const listeners: Record<string, (event: any) => void> = {};
  const self: any = {
    addEventListener: (type: string, fn: (event: any) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn().mockResolvedValue(undefined) },
  };
  const caches = {
    open: vi.fn().mockResolvedValue({ addAll: vi.fn().mockResolvedValue(undefined), put: vi.fn() }),
    match: vi.fn().mockResolvedValue(undefined),
    keys: vi.fn().mockResolvedValue([]),
    delete: vi.fn(),
  };
  const source = swSource;
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  // Network is stubbed: the handlers under test must not reach a real server.
  const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
  new Function('self', 'caches', 'URL', 'Response', 'console', 'fetch', source)(
    self,
    caches,
    URL,
    Response,
    console,
    fetchMock
  );
  return { fetchListener: listeners.fetch, source };
}

function fetchEvent(url: string, init: { method?: string; mode?: RequestMode } = {}) {
  const request = { url, method: init.method || 'GET', mode: init.mode || 'cors' };
  return { request, respondWith: vi.fn() };
}

describe('service worker: API requests are never intercepted', () => {
  it('does not call respondWith for same-origin /api requests', () => {
    const { fetchListener } = loadServiceWorker();
    const event = fetchEvent('https://jothy-builder-erp-2026.vercel.app/api/dashboard/overview');
    fetchListener(event);
    expect(event.respondWith).not.toHaveBeenCalled();
  });

  it('does not call respondWith for cross-origin /api requests to the Render API', () => {
    const { fetchListener } = loadServiceWorker();
    const event = fetchEvent('https://erp-api.onrender.com/api/dashboard/overview');
    fetchListener(event);
    expect(event.respondWith).not.toHaveBeenCalled();
  });

  it('still handles static assets (PWA behaviour is preserved)', () => {
    const { fetchListener } = loadServiceWorker();
    const event = fetchEvent('https://jothy-builder-erp-2026.vercel.app/pwa-192x192.png');
    fetchListener(event);
    expect(event.respondWith).toHaveBeenCalledTimes(1);
  });

  it('still handles navigations (SPA offline fallback is preserved)', () => {
    const { fetchListener } = loadServiceWorker();
    const event = fetchEvent('https://jothy-builder-erp-2026.vercel.app/projects', { mode: 'navigate' });
    fetchListener(event);
    expect(event.respondWith).toHaveBeenCalledTimes(1);
  });

  it('ignores non-GET requests entirely', () => {
    const { fetchListener } = loadServiceWorker();
    const event = fetchEvent('https://erp-api.onrender.com/api/expenses', { method: 'POST' });
    fetchListener(event);
    expect(event.respondWith).not.toHaveBeenCalled();
  });

  it('versions the cache so clients drop the previous cache on activation', () => {
    const { source } = loadServiceWorker();
    expect(source).toMatch(/CACHE_NAME = 'jothy-builder-pwa-v4'/);
  });

  it('never caches API responses (no cache.put path can receive /api URLs)', () => {
    const { source } = loadServiceWorker();
    // The only cache writes happen in the JS/CSS and static-asset branches, which both return before /api.
    expect(source.indexOf("startsWith('/api/')")).toBeLessThan(source.indexOf('caches.open(CACHE_NAME)'));
  });
});
