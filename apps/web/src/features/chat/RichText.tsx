'use client';

import { Fragment, type ReactNode } from 'react';

const TOKEN_RE =
  /(https?:\/\/[^\s<]+)|(`[^`\n]+`)|(\*[^*\n]+\*)|(_[^_\n]+_)|(~[^~\n]+~)|(@[A-Za-z0-9_]{2,24})/g;

interface RichTextProps {
  text: string;
  isOwn?: boolean;
}

export function RichText({ text, isOwn = false }: RichTextProps) {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  TOKEN_RE.lastIndex = 0;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<Fragment key={`t-${keyIdx++}`}>{text.slice(lastIndex, match.index)}</Fragment>);
    }

    const token = match[0];
    if (match[1]) {
      const cleaned = token.replace(/[.,!?;:)\]]+$/, '');
      const trailing = token.slice(cleaned.length);
      nodes.push(
        <a
          key={`u-${keyIdx++}`}
          href={cleaned}
          target="_blank"
          rel="noopener noreferrer"
          className={
            isOwn
              ? 'underline decoration-bubble-out-foreground/70 underline-offset-2 hover:decoration-bubble-out-foreground'
              : 'text-primary underline decoration-primary/60 underline-offset-2 hover:decoration-primary'
          }
        >
          {cleaned}
        </a>,
      );
      if (trailing) {
        nodes.push(<Fragment key={`tr-${keyIdx++}`}>{trailing}</Fragment>);
      }
    } else if (match[2]) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className={
            isOwn
              ? 'rounded bg-black/20 px-1 py-0.5 font-mono text-[0.85em]'
              : 'rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]'
          }
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (match[3]) {
      nodes.push(<strong key={`b-${keyIdx++}`}>{token.slice(1, -1)}</strong>);
    } else if (match[4]) {
      nodes.push(<em key={`i-${keyIdx++}`}>{token.slice(1, -1)}</em>);
    } else if (match[5]) {
      nodes.push(<del key={`s-${keyIdx++}`}>{token.slice(1, -1)}</del>);
    } else if (match[6]) {
      nodes.push(
        <span
          key={`m-${keyIdx++}`}
          className={
            isOwn
              ? 'font-semibold underline decoration-bubble-out-foreground/40 underline-offset-2'
              : 'font-semibold text-primary'
          }
        >
          {token}
        </span>,
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={`e-${keyIdx++}`}>{text.slice(lastIndex)}</Fragment>);
  }

  return <>{nodes}</>;
}
