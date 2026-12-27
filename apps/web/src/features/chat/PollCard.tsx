'use client';

import type { PollDTO } from '@chat/shared';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PollCardProps {
  poll: PollDTO;
  meId: string;
  isOwn: boolean;
  onVote: (optionId: string) => void;
}

export function PollCard({ poll, meId, isOwn, onVote }: PollCardProps) {
  const totalVotes = poll.options.reduce((sum, opt) => sum + opt.voterIds.length, 0);

  return (
    <div className="min-w-[230px] max-w-[300px] space-y-2 py-0.5">
      <div>
        <p className="text-sm font-semibold leading-snug">{poll.question}</p>
        <p
          className={cn(
            'text-[0.6875rem]',
            isOwn ? 'text-bubble-out-foreground/80' : 'text-muted-foreground',
          )}
        >
          {poll.allowMultiple ? 'Select one or more' : 'Select one'} · {totalVotes}{' '}
          {totalVotes === 1 ? 'vote' : 'votes'}
        </p>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt) => {
          const voted = opt.voterIds.includes(meId);
          const pct = totalVotes > 0 ? Math.round((opt.voterIds.length / totalVotes) * 100) : 0;

          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onVote(opt.id)}
              aria-pressed={voted}
              className={cn(
                'relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-lg border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                isOwn
                  ? voted
                    ? 'border-white/70 bg-white/15 text-bubble-out-foreground'
                    : 'border-white/25 bg-white/5 text-bubble-out-foreground hover:bg-white/10'
                  : voted
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-muted/40 text-foreground hover:bg-accent/70',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-200',
                  isOwn ? 'bg-white/15' : 'bg-primary/15',
                )}
                style={{ width: `${pct}%` }}
              />
              <span className="relative flex min-w-0 items-center gap-1.5">
                {voted ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                <span className="truncate font-medium">{opt.text}</span>
              </span>
              <span className="relative shrink-0 text-[0.6875rem] tabular-nums opacity-85">
                {opt.voterIds.length}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
