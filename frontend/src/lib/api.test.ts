// src/lib/api.test.ts
// Session portée par un cookie httpOnly : le frontend ne manipule plus de JWT.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { api, restoreSession, resetSessionRestoreForTests } from './api';
import { setSessionActive } from './sessionState';

type Adapter = NonNullable<Parameters<typeof api.request>[0]['adapter']>;

let calls: { url?: string; method?: string; data?: unknown; headers: Record<string, unknown> }[];

// Remplace la couche réseau d'axios : chaque URL répond le statut indiqué.
function respond(statuses: Record<string, number>, data: unknown = {}) {
  const adapter: Adapter = async (config) => {
    calls.push({ url: config.url, method: config.method, data: config.data, headers: { ...config.headers } });
    const status = statuses[config.url ?? ''] ?? 200;
    const response = { data, status, statusText: '', headers: {}, config };
    if (status >= 400) {
      throw Object.assign(new Error(`HTTP ${status}`), { response, isAxiosError: true });
    }
    return response;
  };
  api.defaults.adapter = adapter;
}

const originalLocation = window.location;

beforeEach(() => {
  calls = [];
  localStorage.clear();
  setSessionActive(false);
  resetSessionRestoreForTests();
  Object.defineProperty(window, 'location', { configurable: true, value: { href: '/' } });
});

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

describe('api client', () => {
  it('copies the CSRF cookie into X-CSRF-Token and never sends an Authorization header', async () => {
    document.cookie = 'thyro_csrf=tok%2B1';
    respond({});
    await api.post('/entries', {});

    expect(calls[0].headers['X-CSRF-Token']).toBe('tok+1');
    expect(calls[0].headers.Authorization).toBeUndefined();
    document.cookie = 'thyro_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  it('sends no CSRF header when there is no CSRF cookie', async () => {
    respond({});
    await api.post('/entries', {});

    expect(calls[0].headers['X-CSRF-Token']).toBeUndefined();
  });

  it('does not redirect on 401 when no session is open (login screen, startup check)', async () => {
    respond({ '/auth/me': 401 });
    await expect(api.get('/auth/me')).rejects.toThrow();

    expect(window.location.href).toBe('/');
  });

  it('redirects to /login on 401 once a session was open (expired or revoked)', async () => {
    setSessionActive(true);
    respond({ '/entries': 401 });
    await expect(api.get('/entries')).rejects.toThrow();

    expect(window.location.href).toBe('/login');
  });
});

describe('restoreSession', () => {
  it('returns the user when the session cookie is valid', async () => {
    respond({}, { id: 'u1' });

    await expect(restoreSession()).resolves.toEqual({ id: 'u1' });
    expect(calls.map((c) => c.url)).toEqual(['/auth/me']);
  });

  it('returns null without a valid session', async () => {
    respond({ '/auth/me': 401 });

    await expect(restoreSession()).resolves.toBeNull();
  });

  it('migrates a legacy localStorage JWT into the cookie, then forgets it', async () => {
    localStorage.setItem('thyro_token', 'legacy-jwt');
    respond({}, { id: 'u1' });

    await expect(restoreSession()).resolves.toEqual({ id: 'u1' });
    expect(calls[0]).toMatchObject({ url: '/auth/session', method: 'post' });
    expect(calls[0].headers.Authorization).toBe('Bearer legacy-jwt');
    // express.json() (mode strict) rejette un corps JSON `null`.
    expect(calls[0].data).toBe('{}');
    expect(calls[1].url).toBe('/auth/me');
    expect(localStorage.getItem('thyro_token')).toBeNull();
  });
});

describe('restoreSession (StrictMode double call)', () => {
  it('runs once even when called twice, so the legacy migration is not raced', async () => {
    localStorage.setItem('thyro_token', 'legacy-jwt');
    respond({}, { id: 'u1' });

    const [a, b] = await Promise.all([restoreSession(), restoreSession()]);

    expect(a).toEqual({ id: 'u1' });
    expect(b).toEqual({ id: 'u1' });
    expect(calls.map((c) => c.url)).toEqual(['/auth/session', '/auth/me']);
  });
});
