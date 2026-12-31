'use client';

import { useState, type FormEvent } from 'react';
import type { CallKind, CallLinkDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Copy, Link2, Loader2 } from 'lucide-react';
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

function downloadIcs(link: CallLinkDTO, joinUrl: string) {
  const start = new Date(link.scheduledFor || link.createdAt);
  const end = new Date(start.getTime() + 30 * 60_000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AllGood//CallLink//EN',
    'BEGIN:VEVENT',
    `UID:${link.id}@allgood`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${link.title.replace(/\n/g, ' ')}`,
    `DESCRIPTION:Join allgood? ${link.kind} call: ${joinUrl}`,
    `URL:${joinUrl}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `allgood-call-${link.code}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface CallLinksDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CallLinksDialog({ open, onOpenChange }: CallLinksDialogProps) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<CallKind>('video');
  const [scheduledFor, setScheduledFor] = useState('');
  const [creating, setCreating] = useState(false);

  const { data: links = [] } = useQuery<CallLinkDTO[]>({
    queryKey: ['call-links'],
    queryFn: () => apiFetch<CallLinkDTO[]>('/api/calls/links'),
    enabled: open,
  });

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await apiFetch<CallLinkDTO>('/api/calls/links', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          kind,
          ...(scheduledFor ? { scheduledFor: new Date(scheduledFor).toISOString() } : {}),
        }),
      });
      setTitle('');
      setScheduledFor('');
      void queryClient.invalidateQueries({ queryKey: ['call-links'] });
      toast.success('Call link created');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create call link');
    } finally {
      setCreating(false);
    }
  };

  const getUrl = (code: string) =>
    typeof window !== 'undefined' ? `${window.location.origin}/chat?joinCall=${code}` : `/chat?joinCall=${code}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="size-4 text-primary" aria-hidden="true" />
            Scheduled call links
          </DialogTitle>
          <DialogDescription>
            Share a reusable invite link or export a calendar (.ics) invite.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleCreate(e)} className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Call title (e.g. Weekend Catchup)"
            maxLength={80}
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as CallKind)}
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="video">Video call</option>
              <option value="audio">Voice call</option>
            </select>
            <Input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <Button type="submit" size="sm" disabled={creating || !title.trim()}>
            {creating ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Create call link
          </Button>
        </form>

        <div className="relay-scroll max-h-52 space-y-2 overflow-y-auto">
          {links.length === 0 ? (
            <p className="text-center text-xs text-muted-foreground">No active call links yet.</p>
          ) : (
            links.map((link) => {
              const joinUrl = getUrl(link.code);
              return (
                <div key={link.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{link.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {link.kind === 'video' ? 'Video' : 'Voice'}
                      {link.scheduledFor ? ` · ${new Date(link.scheduledFor).toLocaleString()}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label="Copy call link"
                      onClick={() =>
                        void navigator.clipboard
                          ?.writeText(joinUrl)
                          .then(() => toast.success('Call link copied'))
                      }
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label="Download calendar invite"
                      onClick={() => downloadIcs(link, joinUrl)}
                    >
                      <Calendar className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
