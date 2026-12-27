import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '@chat/shared';
import { useAuth } from '@/stores/auth';
import { ApiError, apiFetch, setAuthRedirectHandler } from './api';

const mockUser: PublicUser = {
  id: 'u-1',
  name: 'Alice',
  email: 'alice@example.com',
  avatarUrl: null,
  lastSeen: null,
  isDemo: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getAuthHeader(init?: RequestInit): string | null {
  const headers = new Headers(init?.headers);
  return headers.get('Authorization');
}

describe('apiFetch', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const redirectMock = vi.fn<(path: string) => void>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    redirectMock.mockReset();
    setAuthRedirectHandler(redirectMock);
    useAuth.getState().clear();
    useAuth.getState().setSession({
      user: mockUser,
      accessToken: 'expired-token',
    });
  });

  afterEach(() => {
    setAuthRedirectHandler(null);
    vi.unstubAllGlobals();
  });

  it('retries once after 401 when refresh succeeds and uses the new Bearer token', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Token expired' } }, 401),
      )
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'fresh-token' }, 200))
      .mockResolvedValueOnce(jsonResponse({ ok: true, value: 42 }, 200));

    const result = await apiFetch<{ ok: boolean; value: number }>('/api/conversations');

    expect(result).toEqual({ ok: true, value: 42 });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/conversations');
    expect(getAuthHeader(fetchMock.mock.calls[0]?.[1])).toBe('Bearer expired-token');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');

    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/auth/refresh');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[1]?.[1]?.credentials).toBe('include');

    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/conversations');
    expect(getAuthHeader(fetchMock.mock.calls[2]?.[1])).toBe('Bearer fresh-token');

    expect(useAuth.getState().accessToken).toBe('fresh-token');
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('uses a single /api/auth/refresh call for concurrent 401 responses (single-flight)', async () => {
    let resolveRefresh!: (res: Response) => void;
    const refreshPromise = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    fetchMock.mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') {
        return refreshPromise;
      }
      const auth = getAuthHeader(init);
      if (auth === 'Bearer fresh-token') {
        return Promise.resolve(jsonResponse({ url }));
      }
      return Promise.resolve(
        jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
      );
    });

    const p1 = apiFetch<{ url: string }>('/api/a');
    const p2 = apiFetch<{ url: string }>('/api/b');
    const p3 = apiFetch<{ url: string }>('/api/c');

    await Promise.resolve();
    await Promise.resolve();
    resolveRefresh(jsonResponse({ accessToken: 'fresh-token' }, 200));

    const results = await Promise.all([p1, p2, p3]);
    expect(results).toEqual([{ url: '/api/a' }, { url: '/api/b' }, { url: '/api/c' }]);

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh');
    expect(refreshCalls).toHaveLength(1);
    expect(useAuth.getState().accessToken).toBe('fresh-token');
  });

  it('clears auth, redirects to /login, and throws ApiError when refresh fails', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'INVALID_REFRESH', message: 'Refresh expired' } }, 401),
      );

    await expect(apiFetch('/api/conversations')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'INVALID_REFRESH',
    });

    expect(useAuth.getState().user).toBeNull();
    expect(useAuth.getState().accessToken).toBeNull();
    expect(useAuth.getState().status).toBe('unauthenticated');
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith('/login');
  });

  it('does not call /api/auth/refresh on 401 when tabScopedDemo is true', async () => {
    useAuth.getState().setSession({
      user: { ...mockUser, isDemo: true },
      accessToken: 'demo-tab-token',
      tabScopedDemo: true,
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Demo expired' } }, 401),
    );

    const err = await apiFetch('/api/conversations').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect((err as ApiError).code).toBe('UNAUTHORIZED');

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh');
    expect(refreshCalls).toHaveLength(0);
    expect(useAuth.getState().user).toBeNull();
    expect(useAuth.getState().accessToken).toBeNull();
    expect(useAuth.getState().status).toBe('unauthenticated');
    expect(useAuth.getState().tabScopedDemo).toBe(false);
    expect(redirectMock).toHaveBeenCalledWith('/login');
  });

  it('handles 204 No Content and does not retry auth endpoints on 401', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const res = await apiFetch<void>('/api/auth/logout', { method: 'POST' });
    expect(res).toBeUndefined();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { code: 'INVALID_CREDENTIALS', message: 'Bad login' } }, 401),
    );
    await expect(
      apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({}) }),
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('triggers ZERO /api/auth/refresh calls for concurrent 401s on a tabScopedDemo session', async () => {
    useAuth.getState().setSession({
      user: { ...mockUser, isDemo: true },
      accessToken: 'demo-tab-token',
      tabScopedDemo: true,
    });

    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;
    const firstRes = new Promise<Response>((r) => {
      resolveFirst = r;
    });
    const secondRes = new Promise<Response>((r) => {
      resolveSecond = r;
    });

    fetchMock.mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/a') return firstRes;
      if (url === '/api/b') return secondRes;
      return Promise.resolve(jsonResponse({ error: { code: 'SHOULD_NOT_REFRESH' } }, 500));
    });

    const p1 = apiFetch('/api/a').catch((e: unknown) => e);
    const p2 = apiFetch('/api/b').catch((e: unknown) => e);

    resolveFirst(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired A' } }, 401));
    await p1;
    // Second 401 arrives AFTER the first already cleared tabScopedDemo=false!
    resolveSecond(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired B' } }, 401));
    const [err1, err2] = await Promise.all([p1, p2]);

    expect(err1).toBeInstanceOf(ApiError);
    expect(err2).toBeInstanceOf(ApiError);
    expect((err1 as ApiError).status).toBe(401);
    expect((err2 as ApiError).status).toBe(401);

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh');
    expect(refreshCalls).toHaveLength(0);
    expect(useAuth.getState().user).toBeNull();
    expect(useAuth.getState().accessToken).toBeNull();
    expect(useAuth.getState().tabScopedDemo).toBe(false);
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith('/login');
  });

  it('shares ONE /api/auth/refresh call when useAuth.bootstrap() and apiFetch() run concurrently', async () => {
    useAuth.getState().clear();
    // Simulate unauthenticated boot state with an expired/missing token
    useAuth.setState({ status: 'loading', accessToken: 'old-token', user: null });

    let resolveRefresh!: (res: Response) => void;
    const refreshPromise = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    fetchMock.mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') {
        return refreshPromise;
      }
      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse({ user: mockUser }, 200));
      }
      if (url === '/api/conversations') {
        const auth = getAuthHeader(init);
        if (auth === 'Bearer shared-fresh-token') {
          return Promise.resolve(jsonResponse({ items: [] }, 200));
        }
        return Promise.resolve(
          jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });

    const bootPromise = useAuth.getState().bootstrap();
    const fetchPromise = apiFetch<{ items: unknown[] }>('/api/conversations');

    await Promise.resolve();
    await Promise.resolve();
    resolveRefresh(jsonResponse({ accessToken: 'shared-fresh-token' }, 200));

    const [, data] = await Promise.all([bootPromise, fetchPromise]);
    expect(data).toEqual({ items: [] });

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh');
    expect(refreshCalls).toHaveLength(1);
    expect(useAuth.getState().status).toBe('authenticated');
    expect(useAuth.getState().accessToken).toBe('shared-fresh-token');
    expect(useAuth.getState().user).toEqual(mockUser);
  });

  it('does not overwrite session or sessionStorage when clear() or setSession(otherUser) runs during refresh', async () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    } satisfies Storage;
    vi.stubGlobal('window', { sessionStorage: fakeStorage, location: { pathname: '/chat' } });

    const otherUser: PublicUser = {
      id: 'u-2',
      name: 'Bob Demo',
      email: 'bob@demo.local',
      avatarUrl: null,
      lastSeen: null,
      isDemo: true,
    };

    let resolveRefresh!: (res: Response) => void;
    const refreshPromise = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    fetchMock.mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') return refreshPromise;
      return Promise.resolve(
        jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
      );
    });

    const staleCall = apiFetch('/api/conversations').catch((e: unknown) => e);
    await Promise.resolve();
    await Promise.resolve();

    // User switches into a tab-scoped demo session while refresh is still in flight
    useAuth.getState().setSession({
      user: otherUser,
      accessToken: 'bob-demo-token',
      tabScopedDemo: true,
    });

    resolveRefresh(jsonResponse({ accessToken: 'alice-stale-token' }, 200));
    const err = await staleCall;

    expect(err).toBeInstanceOf(ApiError);
    expect(useAuth.getState().user).toEqual(otherUser);
    expect(useAuth.getState().accessToken).toBe('bob-demo-token');
    expect(useAuth.getState().tabScopedDemo).toBe(true);
    expect(redirectMock).not.toHaveBeenCalled();

    const persisted = JSON.parse(store.get('relay:demo-tab-session') ?? '{}') as {
      accessToken?: string;
      user?: PublicUser;
    };
    expect(persisted.accessToken).toBe('bob-demo-token');
    expect(persisted.user).toEqual(otherUser);

    // Also verify clear() mid-flight keeps state cleared
    useAuth.getState().setSession({ user: mockUser, accessToken: 'alice-2' });
    let resolveRefresh2!: (res: Response) => void;
    const refreshPromise2 = new Promise<Response>((resolve) => {
      resolveRefresh2 = resolve;
    });
    fetchMock.mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') return refreshPromise2;
      return Promise.resolve(
        jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
      );
    });

    const staleCall2 = apiFetch('/api/messages').catch((e: unknown) => e);
    await Promise.resolve();
    await Promise.resolve();
    useAuth.getState().clear();
    resolveRefresh2(jsonResponse({ accessToken: 'alice-stale-token-2' }, 200));
    await staleCall2;

    expect(useAuth.getState().user).toBeNull();
    expect(useAuth.getState().accessToken).toBeNull();
    expect(useAuth.getState().status).toBe('unauthenticated');
  });
});
