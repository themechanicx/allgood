import { useAuth } from '@/stores/auth';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type ApiFetchInit = RequestInit & {
  skipAuthRefresh?: boolean;
};

export type AuthRedirectHandler = (path: string) => void;

const SKIP_REFRESH_PATHS = new Set([
  '/api/auth/refresh',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
]);

const PUBLIC_PATHS = new Set(['/', '/login', '/signup', '/demo/join']);

let authRedirectHandler: AuthRedirectHandler | null = null;
let refreshInFlight: Promise<string> | null = null;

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

async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    const data: unknown = await res.json();
    if (typeof data === 'object' && data !== null && 'error' in data) {
      const errObj = (data as { error?: unknown }).error;
      if (typeof errObj === 'object' && errObj !== null) {
        const record = errObj as { code?: unknown; message?: unknown; details?: unknown };
        const code = typeof record.code === 'string' && record.code ? record.code : 'REQUEST_FAILED';
        const message =
          typeof record.message === 'string' && record.message
            ? record.message
            : res.statusText || code;
        return new ApiError(res.status, code, message, record.details);
      }
    }
  } catch {
    // Non-JSON error body (e.g. proxy 502 HTML page).
  }
  return new ApiError(res.status, 'REQUEST_FAILED', res.statusText || `HTTP ${res.status}`);
}

export async function refreshAccessToken(): Promise<string> {
  if (useAuth.getState().tabScopedDemo) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Demo session expired');
  }
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) {
      throw await parseErrorResponse(res);
    }

    let data: unknown;
    try {
      data = await res.json();
    } catch {
      throw new ApiError(401, 'UNAUTHORIZED', 'Invalid refresh response');
    }

    const token =
      typeof data === 'object' &&
      data !== null &&
      'accessToken' in data &&
      typeof data.accessToken === 'string'
        ? data.accessToken
        : '';

    if (!token) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing access token in refresh response');
    }

    useAuth.getState().setAccessToken(token);
    return token;
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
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

  const execute = (token: string | null): Promise<Response> =>
    fetch(path, {
      ...fetchInit,
      credentials: 'include',
      headers: buildHeaders(fetchInit, token),
    });

  let res = await execute(useAuth.getState().accessToken);

  if (res.status === 401 && canRefresh) {
    if (useAuth.getState().tabScopedDemo) {
      const apiError = await parseErrorResponse(res);
      useAuth.getState().clear();
      redirectToLogin();
      throw apiError;
    }

    let freshToken: string;
    try {
      freshToken = await refreshAccessToken();
    } catch (refreshErr) {
      useAuth.getState().clear();
      redirectToLogin();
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
