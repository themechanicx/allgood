'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { ConversationDTO, PublicUser, RoomInfoDTO } from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, Lock, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import { useAuth } from '@/stores/auth';
import { upsertConversation } from '@/features/chat/messageCache';
import { CONVERSATIONS_QUERY_KEY } from '@/features/chat/useConversations';

interface CreateRoomResponse {
  room: RoomInfoDTO;
  conversation: ConversationDTO;
  joinUrl: string;
  user?: PublicUser;
  accessToken?: string;
}

interface CreateRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateRoomDialog({ open, onOpenChange }: CreateRoomDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setSession = useAuth((s) => s.setSession);
  const authStatus = useAuth((s) => s.status);

  const [name, setName] = useState('');
  const [ttlHours, setTtlHours] = useState<1 | 24>(1);
  const [passcode, setPasscode] = useState('');
  const [creating, setCreating] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      const res = await apiFetch<CreateRoomResponse>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmed,
          ttlHours,
          passcode: passcode.trim() || undefined,
        }),
      });

      if (res.user && res.accessToken && authStatus !== 'authenticated') {
        resetClientSessionState(queryClient);
        setSession({ user: res.user, accessToken: res.accessToken, tabScopedDemo: false });
      } else {
        queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
          upsertConversation(prev, res.conversation),
        );
      }

      if (navigator.clipboard) {
        await navigator.clipboard.writeText(res.joinUrl).catch(() => undefined);
      }
      toast.success('Instant Room created — invite link copied!');
      setName('');
      setPasscode('');
      onOpenChange(false);
      router.push(`/chat/${res.conversation.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create room');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            Create Instant Room
          </DialogTitle>
          <DialogDescription>
            Share one link — anyone joins chat, file drop, and 4-person video call with zero
            signup. Everything auto-deletes when the timer ends.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="room-name" className="text-xs font-medium text-muted-foreground">
              Room name
            </label>
            <Input
              id="room-name"
              name="roomName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              placeholder="e.g. Study Group, Quick File Drop"
              required
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Self-destruct after</span>
            <div className="grid grid-cols-2 gap-2">
              {([1, 24] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={ttlHours === h}
                  onClick={() => setTtlHours(h)}
                  className={
                    ttlHours === h
                      ? 'rounded-lg border border-primary bg-primary/10 px-3 py-2 text-sm font-medium text-primary'
                      : 'rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm font-medium text-foreground hover:bg-accent'
                  }
                >
                  {h === 1 ? '1 hour' : '24 hours'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="room-passcode"
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
            >
              <Lock className="size-3" aria-hidden="true" />
              Passcode (optional)
            </label>
            <Input
              id="room-passcode"
              name="roomPasscode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              minLength={4}
              maxLength={32}
              placeholder="4–32 characters"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating || !name.trim()}>
              {creating ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Creating…
                </>
              ) : (
                'Create & Copy Link'
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
