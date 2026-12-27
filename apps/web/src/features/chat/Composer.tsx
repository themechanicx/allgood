'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { Send } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';

const TYPING_THROTTLE_MS = 3000;
const TYPING_IDLE_MS = 2500;
const MAX_TEXTAREA_HEIGHT_PX = 140;

interface ComposerProps {
  conversationId: string;
  disabled?: boolean;
  onSend: (text: string) => boolean;
}

export function Composer({ conversationId, disabled = false, onSend }: ComposerProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const isTypingRef = useRef(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const emitStopTyping = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      lastTypingEmitRef.current = 0;
      const socket = getSocket();
      if (socket.connected) {
        socket.emit('typing', { conversationId, isTyping: false });
      }
    }
  }, [conversationId]);

  const scheduleTypingPing = useCallback(
    (nextText: string) => {
      if (!nextText.trim()) {
        emitStopTyping();
        return;
      }

      const now = Date.now();
      if (!isTypingRef.current || now - lastTypingEmitRef.current >= TYPING_THROTTLE_MS) {
        isTypingRef.current = true;
        lastTypingEmitRef.current = now;
        const socket = getSocket();
        if (socket.connected) {
          socket.emit('typing', { conversationId, isTyping: true });
        }
      }

      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = setTimeout(() => {
        idleTimerRef.current = null;
        if (isTypingRef.current) {
          isTypingRef.current = false;
          lastTypingEmitRef.current = 0;
          const socket = getSocket();
          if (socket.connected) {
            socket.emit('typing', { conversationId, isTyping: false });
          }
        }
      }, TYPING_IDLE_MS);
    },
    [conversationId, emitStopTyping],
  );

  // Stop typing and reset composer when conversation changes or unmounts.
  useEffect(() => {
    return () => {
      emitStopTyping();
    };
  }, [emitStopTyping]);

  useEffect(() => {
    setValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [conversationId]);

  useEffect(() => {
    if (disabled) {
      emitStopTyping();
    }
  }, [disabled, emitStopTyping]);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX)}px`;
  }, []);

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const next = e.target.value;
    setValue(next);
    adjustHeight();
    scheduleTypingPing(next);
  };

  const handleSubmit = () => {
    if (disabled) return;
    const trimmed = value.trim();
    if (!trimmed) return;
    emitStopTyping();
    if (onSend(trimmed)) {
      setValue('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus();
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSend = !disabled && value.trim().length > 0;

  return (
    <div className="shrink-0 bg-background px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
        <div
          className={cn(
            'flex min-h-11 flex-1 items-end rounded-3xl border border-border-strong/55 bg-card px-4 py-2 shadow-xs transition-colors focus-within:border-ring',
            disabled && 'opacity-65',
          )}
        >
          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onBlur={emitStopTyping}
            disabled={disabled}
            rows={1}
            maxLength={4000}
            placeholder="Message"
            aria-label="Message"
            className="relay-scroll max-h-[140px] w-full resize-none bg-transparent py-0.5 text-base leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed sm:text-sm sm:leading-5"
          />
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSend}
          aria-label="Send message"
          className={cn(
            'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-colors',
            'hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            'disabled:pointer-events-none disabled:opacity-45',
          )}
        >
          <Send className="size-4.5 translate-x-[-1px]" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
