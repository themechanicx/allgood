import type { PublicUser } from '@chat/shared';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/stores/auth';

export interface StartDemoResponse {
  user: PublicUser;
  accessToken: string;
  friendLoginUrl: string;
}

export interface JoinDemoResponse {
  user: PublicUser;
  accessToken: string;
}

export function buildSameBrowserFriendUrl(friendLoginUrl: string): string {
  const isAbsolute = /^https?:\/\//i.test(friendLoginUrl);
  const url = new URL(friendLoginUrl, 'http://localhost');
  url.searchParams.set('tab', '1');

  if (isAbsolute) {
    return url.toString();
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export async function startFreshDemo(): Promise<StartDemoResponse> {
  const result = await apiFetch<StartDemoResponse>('/api/demo', {
    method: 'POST',
    skipAuthRefresh: true,
  });

  useAuth.getState().setSession({
    user: result.user,
    accessToken: result.accessToken,
    friendLoginUrl: result.friendLoginUrl,
    tabScopedDemo: false,
  });

  return result;
}

export async function joinDemo(
  token: string,
  isSameBrowserTab: boolean,
): Promise<JoinDemoResponse> {
  const result = await apiFetch<JoinDemoResponse>('/api/demo/join', {
    method: 'POST',
    skipAuthRefresh: true,
    body: JSON.stringify({
      token,
      setCookie: !isSameBrowserTab,
    }),
  });

  useAuth.getState().setSession({
    user: result.user,
    accessToken: result.accessToken,
    friendLoginUrl: null,
    tabScopedDemo: isSameBrowserTab,
  });

  return result;
}

export function getDemoErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 || err.code === 'RATE_LIMITED') {
      return 'Too many demos started from this network. Please try again later or create an account.';
    }
    return err.message;
  }
  return 'Unable to reach the server. Please try again.';
}
