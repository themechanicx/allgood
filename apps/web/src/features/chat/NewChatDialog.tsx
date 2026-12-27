'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PublicUser } from '@chat/shared';
import { Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { useCreateDirectConversation } from './useConversations';
import { useUserSearch } from './useUserSearch';

interface NewChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NewChatDialog({ open, onOpenChange }: NewChatDialogProps) {
  const router = useRouter();
  const isDemo = useAuth((s) => Boolean(s.user?.isDemo));
  const [query, setQuery] = useState('');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  const createDirect = useCreateDirectConversation();
  const { results, isSearching, error } = useUserSearch(query, open);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setPendingUserId(null);
    }
  }, [open]);

  const handleSelectUser = async (user: PublicUser) => {
    if (pendingUserId) return;
    setPendingUserId(user.id);
    try {
      const conv = await createDirect.mutateAsync({ userId: user.id });
      onOpenChange(false);
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start conversation');
    } finally {
      setPendingUserId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>New chat</DialogTitle>
          <DialogDescription>Search by name or email to start a direct message.</DialogDescription>
        </DialogHeader>

        {isDemo ? (
          <p className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Demo accounts keep real users hidden from search. Your direct chat with Demo Friend is
            already in your list.
          </p>
        ) : null}

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people…"
            aria-label="Search people"
            autoFocus
            className="pl-9 text-base sm:text-sm"
          />
        </div>

        <div className="relay-scroll max-h-64 min-h-24 overflow-y-auto -mx-1 px-1">
          {!query.trim() ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Type a name or exact email address.
            </p>
          ) : isSearching ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
              <span>Searching…</span>
            </div>
          ) : error ? (
            <p className="py-6 text-center text-sm text-danger">{error}</p>
          ) : results.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No matching users found.</p>
          ) : (
            <ul className="space-y-1">
              {results.map((person) => {
                const busy = pendingUserId === person.id;
                return (
                  <li key={person.id}>
                    <button
                      type="button"
                      disabled={Boolean(pendingUserId)}
                      onClick={() => void handleSelectUser(person)}
                      className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:opacity-60"
                    >
                      <ChatAvatar
                        name={person.name}
                        seed={person.id}
                        avatarUrl={person.avatarUrl}
                        online={Boolean(person.online)}
                        size="md"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {person.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {person.email}
                        </span>
                      </span>
                      {busy ? (
                        <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
