import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '@chat/shared';
import { useAuth } from '@/stores/auth';
import { buildSameBrowserFriendUrl, joinDemo, startFreshDemo } from './demoApi';

const demoYou: PublicUser = {
  id: 'demo-you-1',
  name: 'You (demo)',
  email: 'demo-1@demo.local',
  avatarUrl: null,
  lastSeen: null,
  isDemo: true,
};

const demoFriend: PublicUser = {
  id: 'demo-friend-1',
  name: 'Demo Friend',
  email: 'demo-2@demo.local',
  avatarUrl: null,
  lastSeen: null,
  isDemo: true,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('demoApi', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    useAuth.getState().clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('startFreshDemo() calls POST /api/demo and saves session with friendLoginUrl and tabScopedDemo: false', async () => {
    const friendLoginUrl = 'http://localhost:3000/demo/join?t=secret-token-123';
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          user: demoYou,
          accessToken: 'you-access-token',
          friendLoginUrl,
        },
        201,
      ),
    );

    const result = await startFreshDemo();

    expect(result).toEqual({
      user: demoYou,
      accessToken: 'you-access-token',
      friendLoginUrl,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/demo');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');

    const auth = useAuth.getState();
    expect(auth.status).toBe('authenticated');
    expect(auth.user).toEqual(demoYou);
    expect(auth.accessToken).toBe('you-access-token');
    expect(auth.friendLoginUrl).toBe(friendLoginUrl);
    expect(auth.tabScopedDemo).toBe(false);
  });

  it('buildSameBrowserFriendUrl() safely appends tab=1 without clobbering existing ?t= query params', () => {
    const abs = buildSameBrowserFriendUrl('http://localhost:3000/demo/join?t=abc_123-xyz');
    const absParsed = new URL(abs);
    expect(absParsed.origin).toBe('http://localhost:3000');
    expect(absParsed.pathname).toBe('/demo/join');
    expect(absParsed.searchParams.get('t')).toBe('abc_123-xyz');
    expect(absParsed.searchParams.get('tab')).toBe('1');

    const rel = buildSameBrowserFriendUrl('/demo/join?t=rel-token&foo=bar');
    expect(rel).toBe('/demo/join?t=rel-token&foo=bar&tab=1');

    const alreadyTagged = buildSameBrowserFriendUrl('https://relay.app/demo/join?t=tok&tab=0');
    const taggedParsed = new URL(alreadyTagged);
    expect(taggedParsed.searchParams.get('t')).toBe('tok');
    expect(taggedParsed.searchParams.get('tab')).toBe('1');
  });

  it('joinDemo() sends { token, setCookie: false } and sets tabScopedDemo: true for same-browser tab', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          user: demoFriend,
          accessToken: 'friend-tab-token',
        },
        200,
      ),
    );

    const result = await joinDemo('join-token-1', true);

    expect(result).toEqual({
      user: demoFriend,
      accessToken: 'friend-tab-token',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/demo/join');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      token: 'join-token-1',
      setCookie: false,
    });

    const auth = useAuth.getState();
    expect(auth.status).toBe('authenticated');
    expect(auth.user).toEqual(demoFriend);
    expect(auth.accessToken).toBe('friend-tab-token');
    expect(auth.tabScopedDemo).toBe(true);
    expect(auth.friendLoginUrl).toBeNull();
  });

  it('joinDemo() sends { token, setCookie: true } and sets tabScopedDemo: false for incognito/separate browser', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          user: demoFriend,
          accessToken: 'friend-cookie-token',
        },
        200,
      ),
    );

    await joinDemo('join-token-2', false);

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      token: 'join-token-2',
      setCookie: true,
    });

    const auth = useAuth.getState();
    expect(auth.status).toBe('authenticated');
    expect(auth.user).toEqual(demoFriend);
    expect(auth.accessToken).toBe('friend-cookie-token');
    expect(auth.tabScopedDemo).toBe(false);
    expect(auth.friendLoginUrl).toBeNull();
  });

  it('joinDemo() clears any stale friendLoginUrl from a prior session', async () => {
    useAuth.getState().setSession({
      user: demoYou,
      accessToken: 'prior-you-token',
      friendLoginUrl: 'http://localhost:3000/demo/join?t=stale-token',
      tabScopedDemo: false,
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          user: demoFriend,
          accessToken: 'friend-cookie-token',
        },
        200,
      ),
    );

    await joinDemo('fresh-join-token', false);

    const auth = useAuth.getState();
    expect(auth.user).toEqual(demoFriend);
    expect(auth.accessToken).toBe('friend-cookie-token');
    expect(auth.tabScopedDemo).toBe(false);
    expect(auth.friendLoginUrl).toBeNull();
  });
});
