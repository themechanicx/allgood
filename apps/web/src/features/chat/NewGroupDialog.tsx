'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { PublicUser } from '@chat/shared';
import { Loader2, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { useCreateGroupConversation } from './useConversations';
import { useUserSearch } from './useUserSearch';

const MAX_GROUP_MEMBERS = 49;

interface NewGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NewGroupDialog({ open, onOpenChange }: NewGroupDialogProps) {
  const router = useRouter();
  const isDemo = useAuth((s) => Boolean(s.user?.isDemo));
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PublicUser[]>([]);

  const createGroup = useCreateGroupConversation();
  const { results, isSearching, error } = useUserSearch(query, open);

  useEffect(() => {
    if (!open) {
      setName('');
      setQuery('');
      setSelected([]);
    }
  }, [open]);

  const selectedIds = new Set(selected.map((u) => u.id));
  const filteredResults = results.filter((u) => !selectedIds.has(u.id));

  const handleAdd = (user: PublicUser) => {
    if (selected.length >= MAX_GROUP_MEMBERS) {
      toast.error(`Groups can include up to ${MAX_GROUP_MEMBERS} other members.`);
      return;
    }
    setSelected((prev) => [...prev, user]);
    setQuery('');
  };

  const handleRemove = (userId: string) => {
    setSelected((prev) => prev.filter((u) => u.id !== userId));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || selected.length === 0 || createGroup.isPending) return;

    try {
      const conv = await createGroup.mutateAsync({
        name: trimmedName,
        memberIds: selected.map((u) => u.id),
      });
      onOpenChange(false);
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create group');
    }
  };

  const canSubmit = name.trim().length > 0 && selected.length > 0 && !createGroup.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>Name your group and add at least one member.</DialogDescription>
        </DialogHeader>

        {isDemo ? (
          <p className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Demo accounts cannot search real users. Your Demo Friend is already in your chat list.
          </p>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-4">
          <div className="grid gap-1.5">
            <label htmlFor="group-name-input" className="text-xs font-medium text-foreground">
              Group name
            </label>
            <Input
              id="group-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Weekend plans"
              maxLength={50}
              required
              autoFocus
              className="text-base sm:text-sm"
            />
          </div>

          {selected.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" aria-label="Selected members">
              {selected.map((person) => (
                <span
                  key={person.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted py-1 pr-1.5 pl-2.5 text-xs font-medium text-foreground"
                >
                  <span className="max-w-36 truncate">{person.name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemove(person.id)}
                    aria-label={`Remove ${person.name}`}
                    className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people to add…"
              aria-label="Search people to add"
              className="pl-9 text-base sm:text-sm"
            />
          </div>

          <div className="relay-scroll max-h-44 min-h-16 overflow-y-auto -mx-1 px-1">
            {!query.trim() ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Search by name or exact email to add members.
              </p>
            ) : isSearching ? (
              <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                <span>Searching…</span>
              </div>
            ) : error ? (
              <p className="py-4 text-center text-sm text-danger">{error}</p>
            ) : filteredResults.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No matching users found.
              </p>
            ) : (
              <ul className="space-y-1">
                {filteredResults.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      onClick={() => handleAdd(person)}
                      className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                    >
                      <ChatAvatar
                        name={person.name}
                        seed={person.id}
                        avatarUrl={person.avatarUrl}
                        online={Boolean(person.online)}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {person.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {person.email}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {createGroup.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Creating…
                </>
              ) : (
                'Create group'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
