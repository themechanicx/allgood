'use client';

import { Bot, Users } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { getAvatarToneClass, getInitials } from './format';

interface ChatAvatarProps {
  name: string;
  seed: string;
  avatarUrl?: string | null;
  online?: boolean;
  isGroup?: boolean;
  isBot?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses = {
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-12 text-base',
  xl: 'size-24 text-2xl',
} as const;

const dotClasses = {
  sm: 'size-2.5 right-0 bottom-0',
  md: 'size-3 right-0 bottom-0',
  lg: 'size-3.5 right-0 bottom-0',
  xl: 'size-4 right-1 bottom-1',
} as const;

export function ChatAvatar({
  name,
  seed,
  avatarUrl,
  online = false,
  isGroup = false,
  isBot = false,
  size = 'md',
  className,
}: ChatAvatarProps) {
  const tone = getAvatarToneClass(seed);

  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      <Avatar className={cn(sizeClasses[size], 'border-border/80')}>
        {avatarUrl ? <AvatarImage src={avatarUrl} alt={name} /> : null}
        <AvatarFallback className={cn(tone, 'font-semibold tracking-tight')}>
          {isGroup ? (
            <Users className={size === 'sm' ? 'size-4' : 'size-5'} aria-hidden="true" />
          ) : isBot ? (
            <Bot className={size === 'sm' ? 'size-4' : 'size-5'} aria-hidden="true" />
          ) : (
            getInitials(name)
          )}
        </AvatarFallback>
      </Avatar>
      {online ? (
        <span
          aria-label="Online"
          title="Online"
          className={cn(
            'absolute rounded-full bg-accent-dot ring-2 ring-card',
            dotClasses[size],
          )}
        >
          <span className="sr-only">Online</span>
        </span>
      ) : null}
    </span>
  );
}
