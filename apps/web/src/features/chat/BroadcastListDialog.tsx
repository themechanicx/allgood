'use client';

import { useState, type FormEvent } from 'react';
import type { BroadcastListDTO, ContactCardDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Megaphone, Send, Trash2 } from 'lucide-react';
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
import { CONVERSATIONS_QUERY_KEY } from './useConversations';

interface BroadcastListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BroadcastListDialog({ open, onOpenChange }: BroadcastListDialogProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [blastText, setBlastText] = useState<Record<string, string>>({});

  const { data: lists = [], isLoading } = useQuery<BroadcastListDTO[]>({
    queryKey: ['broadcasts'],
    queryFn: () => apiFetch<BroadcastListDTO[]>('/api/broadcasts'),
    enabled: open,
  });
  const { data: contacts = [] } = useQuery<ContactCardDTO[]>({
    queryKey: ['contacts'],
    queryFn: () => apiFetch<ContactCardDTO[]>('/api/contacts'),
    enabled: open,
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['broadcasts'] });

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedIds.length === 0) {
      toast.error('Enter a list name and select at least one contact');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/api/broadcasts', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), recipientIds: selectedIds }),
      });
      setName('');
      setSelectedIds([]);
      refresh();
      toast.success('Broadcast list created');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create broadcast list');
    } finally {
      setCreating(false);
    }
  };

  const handleSend = async (listId: string) => {
    const text = (blastText[listId] ?? '').trim();
    if (!text) return;
    setSendingId(listId);
    try {
      const res = await apiFetch<{ sentCount: number }>(
        `/api/broadcasts/${encodeURIComponent(listId)}/send`,
        { method: 'POST', body: JSON.stringify({ text }) },
      );
      setBlastText((prev) => ({ ...prev, [listId]: '' }));
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      toast.success(`Sent privately to ${res.sentCount} ${res.sentCount === 1 ? 'contact' : 'contacts'}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send broadcast');
    } finally {
      setSendingId(null);
    }
  };

  const handleDelete = async (listId: string) => {
    try {
      await apiFetch(`/api/broadcasts/${encodeURIComponent(listId)}`, { method: 'DELETE' });
      refresh();
      toast.success('Broadcast list deleted');
    } catch {
      toast.error('Could not delete list');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="size-4 text-primary" aria-hidden="true" />
            Broadcast lists
          </DialogTitle>
          <DialogDescription>
            Send one message as separate private direct chats to multiple contacts.
          </DialogDescription>
        </DialogHeader>

        <div className="relay-scroll max-h-[65vh] space-y-4 overflow-y-auto pr-1">
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="List name (e.g. Family Updates)"
              maxLength={60}
            />
            <div className="relay-scroll max-h-28 space-y-1 overflow-y-auto rounded-lg border border-border/70 bg-background p-2 text-xs">
              {contacts.length === 0 ? (
                <p className="text-muted-foreground">No saved contacts yet.</p>
              ) : (
                contacts.map((c) => (
                  <label key={c.userId} className="flex cursor-pointer items-center gap-2 py-0.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(c.userId)}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, c.userId]))
                            : prev.filter((id) => id !== c.userId),
                        )
                      }
                      className="size-3.5 accent-[#075E54]"
                    />
                    <span className="truncate">{c.name}</span>
                  </label>
                ))
              )}
            </div>
            <Button type="submit" size="sm" disabled={creating || !name.trim() || selectedIds.length === 0}>
              {creating ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Create list ({selectedIds.length})
            </Button>
          </form>

          {isLoading ? (
            <p className="text-center text-xs text-muted-foreground">Loading lists…</p>
          ) : lists.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              No broadcast lists yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {lists.map((list) => (
                <div key={list.id} className="space-y-2 rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{list.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {list.recipients.length} recipients: {list.recipients.map((r) => r.name).join(', ')}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${list.name}`}
                      onClick={() => void handleDelete(list.id)}
                      className="size-7 text-muted-foreground hover:text-danger"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                  <div className="flex gap-1.5">
                    <Input
                      value={blastText[list.id] ?? ''}
                      onChange={(e) =>
                        setBlastText((prev) => ({ ...prev, [list.id]: e.target.value }))
                      }
                      placeholder="Write broadcast message…"
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={sendingId === list.id || !(blastText[list.id] ?? '').trim()}
                      onClick={() => void handleSend(list.id)}
                      className="h-8 shrink-0"
                    >
                      {sendingId === list.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Send className="size-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
