import { ApiError, parseErrorResponse, requestRefreshToken } from '@/lib/refresh';
import { useAuth } from '@/stores/auth';

export { ApiError };

export type ApiFetchInit = RequestInit & {
  skipAuthRefresh?: boolean;
};

export type AuthRedirectHandler = (path: string) => void;

const SKIP_REFRESH_PATHS = new Set([
  '/api/auth/refresh',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/google',
  '/api/auth/logout',
]);

const PUBLIC_PATHS = new Set(['/', '/login', '/signup', '/demo/join']);

let authRedirectHandler: AuthRedirectHandler | null = null;

export function setAuthRedirectHandler(handler: AuthRedirectHandler | null): void {
  authRedirectHandler = handler;
}

export function redirectToLogin(): void {
  if (authRedirectHandler) {
    authRedirectHandler('/login');
    return;
  }
  if (typeof window !== 'undefined' && !PUBLIC_PATHS.has(window.location.pathname)) {
    window.location.assign('/login');
  }
}

function getPathname(path: string): string {
  const queryIdx = path.indexOf('?');
  return queryIdx === -1 ? path : path.slice(0, queryIdx);
}

export async function refreshAccessToken(expectedVersion?: number): Promise<string> {
  const initial = useAuth.getState();
  const versionAtStart = expectedVersion ?? initial.sessionVersion;

  if (initial.tabScopedDemo) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Demo session expired');
  }

  const token = await requestRefreshToken();

  const applied = useAuth.getState().setAccessTokenIfVersion(versionAtStart, token);
  if (!applied) {
    throw new ApiError(401, 'SESSION_CHANGED', 'Session changed during refresh');
  }
  return token;
}

function buildHeaders(init: RequestInit | undefined, token: string | null): Headers {
  const headers = new Headers(init?.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (
    init?.body !== undefined &&
    typeof init.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

export async function apiFetch<T = unknown>(path: string, init?: ApiFetchInit): Promise<T> {
  const { skipAuthRefresh = false, ...fetchInit } = init ?? {};
  const pathname = getPathname(path);
  const canRefresh = !skipAuthRefresh && !SKIP_REFRESH_PATHS.has(pathname);

  const startedState = useAuth.getState();
  const startedAsTabScopedDemo = startedState.tabScopedDemo;
  const startedVersion = startedState.sessionVersion;

  const execute = (token: string | null): Promise<Response> =>
    fetch(path, {
      ...fetchInit,
      credentials: 'include',
      headers: buildHeaders(fetchInit, token),
    });

  let res = await execute(startedState.accessToken);

  if (res.status === 401 && canRefresh) {
    if (startedAsTabScopedDemo || useAuth.getState().tabScopedDemo) {
      const apiError = await parseErrorResponse(res);
      if (useAuth.getState().clearIfVersion(startedVersion)) {
        redirectToLogin();
      }
      throw apiError;
    }

    let freshToken: string;
    try {
      freshToken = await refreshAccessToken(startedVersion);
    } catch (refreshErr) {
      if (useAuth.getState().clearIfVersion(startedVersion)) {
        redirectToLogin();
      }
      if (refreshErr instanceof ApiError) {
        throw refreshErr;
      }
      throw new ApiError(401, 'UNAUTHORIZED', 'Session expired');
    }

    res = await execute(freshToken);
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return undefined as T;
  }

  return (await res.json()) as T;
}
