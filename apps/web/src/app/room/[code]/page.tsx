'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { PublicUser, RoomInfoDTO } from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Flame, Loader2, Lock, Users } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import { useAuth } from '@/stores/auth';

interface JoinRoomResponse {
  room: RoomInfoDTO;
  conversationId: string;
  user: PublicUser;
  accessToken: string;
}

export default function RoomJoinPage() {
  const params = useParams<{ code?: string | string[] }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUser = useAuth((s) => s.user);
  const authStatus = useAuth((s) => s.status);
  const bootstrap = useAuth((s) => s.bootstrap);
  const setSession = useAuth((s) => s.setSession);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const code = typeof params?.code === 'string' ? params.code : '';
  const [info, setInfo] = useState<RoomInfoDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    setLoading(true);
    setLoadError(null);
    apiFetch<RoomInfoDTO>(`/api/rooms/${encodeURIComponent(code)}`, { skipAuthRefresh: true })
      .then(setInfo)
      .catch((err: unknown) =>
        setLoadError(err instanceof Error ? err.message : 'Room not found or expired'),
      )
      .finally(() => setLoading(false));
  }, [code]);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    setJoining(true);
    try {
      const res = await apiFetch<JoinRoomResponse>(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        body: JSON.stringify({
          displayName: authStatus === 'authenticated' ? undefined : displayName.trim(),
          passcode: passcode.trim() || undefined,
        }),
      });
      if (authStatus !== 'authenticated') {
        resetClientSessionState(queryClient);
        setSession({ user: res.user, accessToken: res.accessToken, tabScopedDemo: false });
      } else {
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
      }
      router.replace(`/chat/${res.conversationId}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Could not join room');
      setJoining(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="mb-6">
        <Link href="/">
          <BrandMark size="md" />
        </Link>
      </div>

      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm">
        {loading || authStatus === 'loading' ? (
          <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
            Loading room…
          </div>
        ) : loadError || !info ? (
          <div className="space-y-4 text-center">
            <AlertCircle className="mx-auto size-8 text-danger" aria-hidden="true" />
            <h1 className="text-lg font-semibold text-foreground">Room unavailable</h1>
            <p className="text-sm text-muted-foreground">
              {loadError ?? 'This Relay Room may have expired and auto-deleted.'}
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link href="/">Back to home</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleJoin(e)} className="space-y-4">
            <div className="space-y-1 text-center">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                <Flame className="size-3" aria-hidden="true" />
                Instant Room
              </span>
              <h1 className="pt-1 text-xl font-semibold text-foreground">{info.name}</h1>
              <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Users className="size-3.5" aria-hidden="true" />
                  {info.memberCount} inside
                </span>
                <span>·</span>
                <span className="font-mono">{info.code}</span>
              </p>
            </div>

            {authStatus !== 'authenticated' ? (
              <div className="space-y-1.5">
                <label htmlFor="guest-name" className="text-xs font-medium text-muted-foreground">
                  Your name
                </label>
                <Input
                  id="guest-name"
                  name="displayName"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={50}
                  placeholder="Enter display name"
                  required
                />
              </div>
            ) : (
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-center text-xs text-muted-foreground">
                Joining as <span className="font-medium text-foreground">{authUser?.name}</span>
              </p>
            )}

            {info.requiresPasscode ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="join-passcode"
                  className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                >
                  <Lock className="size-3" aria-hidden="true" />
                  Room passcode
                </label>
                <Input
                  id="join-passcode"
                  name="passcode"
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter passcode"
                  required
                />
              </div>
            ) : null}

            {joinError ? (
              <p
                role="alert"
                className="flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                {joinError}
              </p>
            ) : null}

            <Button
              type="submit"
              className="w-full"
              disabled={joining || (authStatus !== 'authenticated' && !displayName.trim())}
            >
              {joining ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Joining…
                </>
              ) : (
                'Join Room'
              )}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
