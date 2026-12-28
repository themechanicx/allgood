'use client';

import { useState } from 'react';
import type { ConversationDTO, MessageDTO } from '@chat/shared';
import { Check, Forward, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ChatAvatar } from './ChatAvatar';
import { getConversationTitle, getOtherMember } from './format';

interface ForwardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceConversationId: string;
  message: MessageDTO | null;
  conversations: ConversationDTO[];
  meId: string;
}

export function ForwardDialog({
  open,
  onOpenChange,
  sourceConversationId,
  message,
  conversations,
  meId,
}: ForwardDialogProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const toggle = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) {
        toast.info('You can forward to up to 5 chats at once');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async () => {
    if (!message || selected.length === 0) return;
    setSending(true);
    try {
      await apiFetch(
        `/api/conversations/${encodeURIComponent(sourceConversationId)}/messages/${encodeURIComponent(message.id)}/forward`,
        {
          method: 'POST',
          body: JSON.stringify({ targetConversationIds: selected }),
        },
      );
      toast.success(
        selected.length === 1 ? 'Message forwarded' : `Forwarded to ${selected.length} chats`,
      );
      setSelected([]);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not forward message');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setSelected([]);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Forward message</DialogTitle>
          <DialogDescription>Choose up to 5 conversations.</DialogDescription>
        </DialogHeader>

        <ul className="relay-scroll max-h-64 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border">
          {conversations.filter((c) => !c.isSecretChat).map((conv) => {
            const isGroup = conv.type === 'group';
            const other = isGroup ? null : getOtherMember(conv, meId);
            const title = getConversationTitle(conv, meId);
            const checked = selected.includes(conv.id);
            const blocked = Boolean(conv.blockedByMe || conv.blockedByOther);

            return (
              <li key={conv.id}>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => toggle(conv.id)}
                  className={cn(
                    'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-accent disabled:opacity-50',
                    checked && 'bg-primary/10',
                  )}
                >
                  <ChatAvatar
                    name={title}
                    seed={isGroup ? conv.id : (other?.user.id ?? conv.id)}
                    avatarUrl={isGroup ? conv.avatarUrl : other?.user.avatarUrl}
                    isGroup={isGroup}
                    size="sm"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                    {title}
                    {blocked ? (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        (Blocked)
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      'inline-flex size-5 shrink-0 items-center justify-center rounded-full border',
                      checked
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border-strong',
                    )}
                  >
                    {checked ? <Check className="size-3" aria-hidden="true" /> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={sending || selected.length === 0}
            onClick={() => void handleSubmit()}
          >
            {sending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Forward className="size-4" aria-hidden="true" />
            )}
            Forward{selected.length > 0 ? ` (${selected.length})` : ''}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
