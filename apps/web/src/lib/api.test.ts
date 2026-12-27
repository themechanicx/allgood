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
});
