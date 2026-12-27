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

export async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    const data: unknown = await res.json();
    if (typeof data === 'object' && data !== null && 'error' in data) {
      const errObj = (data as { error?: unknown }).error;
      if (typeof errObj === 'object' && errObj !== null) {
        const record = errObj as { code?: unknown; message?: unknown; details?: unknown };
        const code =
          typeof record.code === 'string' && record.code ? record.code : 'REQUEST_FAILED';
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

let refreshInFlight: Promise<string> | null = null;

/**
 * Shared single-flight wrapper around POST /api/auth/refresh.
 * Both useAuth.bootstrap() and apiFetch()/socket reconnects MUST share this
 * promise because the server rotates refresh tokens and treats concurrent
 * reuse of the same rt cookie as token theft (revoking all sessions).
 */
export function requestRefreshToken(): Promise<string> {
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

    return token;
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}
