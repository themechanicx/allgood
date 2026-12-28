'use client';

import { useEffect, useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import {
  generateSmartRepliesLocally,
  summarizeWithOnDeviceAi,
  type LocalAiMessageInput,
  type LocalSummaryResult,
} from '@/lib/localAi';

interface ChatAiBarProps {
  messages: LocalAiMessageInput[];
  lastIncomingText: string;
  onUseReply: (reply: string) => void;
  onClose: () => void;
}

export function ChatAiBar({ messages, lastIncomingText, onUseReply, onClose }: ChatAiBarProps) {
  const [summary, setSummary] = useState<LocalSummaryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const replies = generateSmartRepliesLocally(lastIncomingText);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void summarizeWithOnDeviceAi(messages)
      .then((res) => {
        if (active) setSummary(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [messages]);

  return (
    <section
      aria-label="On-device AI assistant"
      className="shrink-0 border-b border-border bg-card/95 px-3 py-2.5 text-xs sm:px-4"
    >
      <div className="mx-auto max-w-3xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-[#075E54] dark:text-[#25D366]">
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>
              {summary?.engine === 'chrome-ai'
                ? 'Chrome Built-in AI (Local)'
                : 'On-Device AI · Zero API Key'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI assistant"
            className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
            <span>Summarizing locally on your device…</span>
          </div>
        ) : summary ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-border/70 bg-muted/45 p-2">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                Catch-up summary
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-foreground">
                {summary.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>

            {(summary.actionItems.length > 0 || summary.questions.length > 0) ? (
              <div className="rounded-xl border border-border/70 bg-muted/45 p-2">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  {summary.actionItems.length > 0 ? 'Action items' : 'Open questions'}
                </p>
                <ul className="list-disc space-y-0.5 pl-4 text-foreground">
                  {(summary.actionItems.length > 0 ? summary.actionItems : summary.questions).map(
                    (item, i) => (
                      <li key={i}>{item}</li>
                    ),
                  )}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Smart replies:
          </span>
          {replies.map((reply) => (
            <button
              key={reply}
              type="button"
              onClick={() => onUseReply(reply)}
              className="rounded-full border border-primary/25 bg-accent/80 px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
            >
              {reply}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
