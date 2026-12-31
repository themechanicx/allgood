import { cn } from '@/lib/utils';

export const APP_NAME = 'allgood?';

interface BrandMarkProps {
  className?: string;
  iconClassName?: string;
  showWordmark?: boolean;
  showTagline?: boolean;
  showRegMark?: boolean;
  variant?: 'default' | 'inverted';
  orientation?: 'row' | 'stack';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const iconSizes = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
  lg: 'h-11 w-11',
  xl: 'h-14 w-14',
} as const;

const wordmarkHeights = {
  sm: 'h-6 w-auto',
  md: 'h-7 w-auto',
  lg: 'h-10 w-auto',
  xl: 'h-12 sm:h-14 w-auto',
} as const;

export function BrandMark({
  className,
  iconClassName,
  showWordmark = true,
  showTagline = false,
  variant = 'default',
  orientation = 'row',
  size = 'md',
}: BrandMarkProps) {
  const isInverted = variant === 'inverted';
  const wordStrokeClass = isInverted
    ? 'stroke-white'
    : 'stroke-[#14122B] dark:stroke-white';
  const questionStrokeClass = isInverted
    ? 'stroke-[#A996FF]'
    : 'stroke-[#5236F5] dark:stroke-[#A996FF]';

  return (
    <span
      className={cn(
        'inline-flex select-none',
        orientation === 'stack'
          ? 'flex-col items-center gap-2 text-center'
          : 'items-center gap-2',
        className,
      )}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={cn(iconSizes[size], 'shrink-0', iconClassName)}
      >
        <rect width="64" height="64" rx="14" fill="#5236F5" />
        <path
          d="M32 8A24 24 0 0 1 32 56H12Q8 56 8 52V32A24 24 0 0 1 32 8Z"
          fill="#FFFFFF"
        />
        <g fill="#5236F5">
          <circle cx="21" cy="32" r="4" />
          <circle cx="32" cy="32" r="4" />
          <circle cx="43" cy="32" r="4" />
        </g>
      </svg>

      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span className="inline-flex items-center">
            <span className="sr-only">{APP_NAME}</span>
            <svg
              viewBox="4 10 668 184"
              fill="none"
              aria-hidden="true"
              className={cn(wordmarkHeights[size], 'shrink-0')}
            >
              <g
                fill="none"
                strokeWidth="19"
                strokeLinecap="round"
                className={wordStrokeClass}
              >
                <circle cx="50" cy="100" r="35" />
                <path d="M85 65V135" />
                <path d="M121 25V135" />
                <path d="M153 25V135" />
                <circle cx="224" cy="100" r="35" />
                <path d="M259 65V143C259 184 219 188 197 169" />
                <circle cx="322" cy="100" r="35" />
                <circle cx="419" cy="100" r="35" />
                <circle cx="516" cy="100" r="35" />
                <path d="M551 25V135" />
                <g className={questionStrokeClass}>
                  <path d="M588 55C588 14 658 14 658 55C658 84 623 81 623 103" />
                  <path d="M623 135h.1" />
                </g>
              </g>
            </svg>
          </span>
          {showTagline ? (
            <span
              className={cn(
                'mt-1.5 text-xs font-medium tracking-wide',
                isInverted ? 'text-white/80' : 'text-muted-foreground',
              )}
            >
              The Communication Network
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
