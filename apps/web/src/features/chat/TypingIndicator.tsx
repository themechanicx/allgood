'use client';

interface TypingIndicatorProps {
  label: string;
}

export function TypingIndicator({ label }: TypingIndicatorProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="flex items-center gap-2 self-start py-1"
    >
      <div className="inline-flex items-center gap-1 rounded-2xl rounded-bl-sm border border-bubble-in-border bg-bubble-in px-3.5 py-2.5 shadow-xs">
        <span
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/75 motion-reduce:animate-none [animation-delay:-0.3s]"
          aria-hidden="true"
        />
        <span
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/75 motion-reduce:animate-none [animation-delay:-0.15s]"
          aria-hidden="true"
        />
        <span
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/75 motion-reduce:animate-none"
          aria-hidden="true"
        />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
