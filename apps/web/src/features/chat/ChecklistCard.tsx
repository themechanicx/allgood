'use client';

import { useState, type FormEvent } from 'react';
import type { ChecklistDTO } from '@chat/shared';
import { CheckSquare, Plus, Square, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

interface ChecklistCardProps {
  conversationId: string;
  messageId: string;
  checklist: ChecklistDTO;
  isOwn: boolean;
}

export function ChecklistCard({
  conversationId,
  messageId,
  checklist,
  isOwn,
}: ChecklistCardProps) {
  const [newItem, setNewItem] = useState('');
  const [busy, setBusy] = useState(false);

  const doneCount = checklist.items.filter((i) => i.done).length;
  const totalCount = checklist.items.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const sendAction = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await apiFetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/checklist`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update checklist');
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newItem.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await apiFetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/checklist`,
        {
          method: 'POST',
          body: JSON.stringify({ action: 'add', text: trimmed }),
        },
      );
      setNewItem('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add item');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(
        'mb-1 min-w-[235px] max-w-[300px] space-y-2 rounded-xl px-3 py-2.5 text-xs',
        isOwn ? 'bg-black/8 dark:bg-black/20' : 'bg-muted/75',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold leading-snug text-foreground">{checklist.title}</p>
        <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary tabular-nums">
          {doneCount}/{totalCount}
        </span>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/60">
        <div
          className="h-full rounded-full bg-[#25D366] transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ul className="space-y-1">
        {checklist.items.map((item) => (
          <li key={item.id} className="group/item flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendAction({ action: 'toggle', itemId: item.id })}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-background/50"
              aria-label={`${item.done ? 'Uncheck' : 'Check'} ${item.text}`}
            >
              {item.done ? (
                <CheckSquare className="size-4 shrink-0 text-[#075E54] dark:text-[#25D366]" aria-hidden="true" />
              ) : (
                <Square className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span
                className={cn(
                  'min-w-0 flex-1 break-words',
                  item.done && 'line-through opacity-60',
                )}
              >
                {item.text}
              </span>
            </button>
            {checklist.items.length > 1 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void sendAction({ action: 'remove', itemId: item.id })}
                aria-label={`Remove ${item.text}`}
                className="rounded p-0.5 text-muted-foreground opacity-50 hover:text-danger hover:opacity-100"
              >
                <Trash2 className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {checklist.items.length < 30 ? (
        <form onSubmit={handleAdd} className="flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            placeholder="Add item…"
            maxLength={140}
            aria-label="Add checklist item"
            className="h-7 min-w-0 flex-1 rounded-lg border border-border/70 bg-background/70 px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !newItem.trim()}
            aria-label="Add item"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#075E54] text-white disabled:opacity-40 dark:bg-[#179c67] dark:text-[#041913]"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </form>
      ) : null}
    </div>
  );
}
