'use client';

import { AlertCircle, Check, CheckCheck, Clock, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMessageTime } from './format';
import type { LocalMessage, MessageDeliveryStatus } from './ticks';

interface StatusTicksProps {
  status: MessageDeliveryStatus;
  variant?: 'bubble' | 'list';
}

export function StatusTicks({ status, variant = 'bubble' }: StatusTicksProps) {
  const isBubble = variant === 'bubble';
  const mutedClass = isBubble ? 'text-bubble-out-foreground/80' : 'text-muted-foreground';
  const readClass = isBubble ? 'text-tick-read' : 'text-sky-600 dark:text-sky-400';

  switch (status) {
    case 'pending':
      return (
        <span aria-label="Pending" title="Pending" className={cn('inline-flex shrink-0', mutedClass)}>
          <Clock className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'sent':
      return (
        <span aria-label="Sent" title="Sent" className={cn('inline-flex shrink-0', mutedClass)}>
          <Check className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'delivered':
      return (
        <span
          aria-label="Delivered"
          title="Delivered"
          className={cn('inline-flex shrink-0', mutedClass)}
        >
          <CheckCheck className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'read':
      return (
        <span aria-label="Read" title="Read" className={cn('inline-flex shrink-0', readClass)}>
          <CheckCheck className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'failed':
      return (
        <span
          aria-label="Failed"
          title="Failed to send"
          className={cn(
            'inline-flex shrink-0',
            isBubble ? 'text-rose-200' : 'text-danger',
          )}
        >
          <AlertCircle className="size-3.5" aria-hidden="true" />
        </span>
      );
  }
}

interface MessageBubbleProps {
  message: LocalMessage;
  isOwn: boolean;
  isGroup: boolean;
  senderName?: string;
  showSenderName: boolean;
  isLastInGroup: boolean;
  status?: MessageDeliveryStatus;
  onRetry?: (clientId: string) => void;
}

export function MessageBubble({
  message,
  isOwn,
  isGroup,
  senderName,
  showSenderName,
  isLastInGroup,
  status,
  onRetry,
}: MessageBubbleProps) {
  if (message.type === 'system') {
    return (
      <div className="my-2 flex justify-center px-4">
        <p className="max-w-[85%] rounded-full border border-border/70 bg-muted/85 px-3 py-1 text-center text-xs text-muted-foreground">
          {message.text}
        </p>
      </div>
    );
  }

  const timeLabel = formatMessageTime(message.createdAt);

  return (
    <div className={cn('flex flex-col', isOwn ? 'items-end' : 'items-start')}>
      <div
        className={cn(
          'relative max-w-[82%] rounded-2xl px-3.5 py-2 text-[0.9375rem] leading-relaxed shadow-xs sm:max-w-[70%] sm:text-sm',
          isOwn
            ? cn(
                'bg-bubble-out text-bubble-out-foreground',
                isLastInGroup && 'rounded-br-sm',
                message.failed && 'ring-1 ring-danger-border/80',
              )
            : cn(
                'border border-bubble-in-border bg-bubble-in text-bubble-in-foreground',
                isLastInGroup && 'rounded-bl-sm',
              ),
        )}
      >
        {isGroup && !isOwn && showSenderName && senderName ? (
          <p className="mb-0.5 text-xs font-semibold text-primary">{senderName}</p>
        ) : null}

        <div className="break-words whitespace-pre-wrap">
          <span>{message.text}</span>
          <span
            className={cn(
              'ml-2 inline-flex translate-y-[2px] items-center gap-1 align-bottom text-[0.6875rem] leading-none tabular-nums select-none',
              isOwn ? 'text-bubble-out-foreground/80' : 'text-muted-foreground',
            )}
          >
            <time dateTime={message.createdAt}>{timeLabel}</time>
            {isOwn && status ? <StatusTicks status={status} variant="bubble" /> : null}
          </span>
        </div>
      </div>

      {isOwn && message.failed && onRetry ? (
        <button
          type="button"
          onClick={() => onRetry(message.clientId)}
          className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-danger-border bg-danger-bg px-2.5 py-1 text-xs font-medium text-danger transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          Retry
        </button>
      ) : null}
    </div>
  );
}
