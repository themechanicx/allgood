import { cn } from '@/lib/utils';

export const APP_NAME = 'Relay';

interface BrandMarkProps {
  className?: string;
  iconClassName?: string;
  showWordmark?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const iconSizes = {
  sm: 'size-7',
  md: 'size-9',
  lg: 'size-11',
} as const;

const textSizes = {
  sm: 'text-base',
  md: 'text-xl',
  lg: 'text-2xl',
} as const;

export function BrandMark({
  className,
  iconClassName,
  showWordmark = true,
  size = 'md',
}: BrandMarkProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={cn(iconSizes[size], 'shrink-0', iconClassName)}
      >
        <rect width="64" height="64" rx="16" className="fill-primary" />
        <path
          d="M18 24.5C18 20.9101 20.9101 18 24.5 18H39.5C43.0899 18 46 20.9101 46 24.5V35.5C46 39.0899 43.0899 42 39.5 42H29L20.5 48.5C19.2 49.45 18 48.6 18 47V24.5Z"
          fill="#FFFFFF"
          fillOpacity="0.96"
        />
        <path
          d="M25.5 30H33.5M33.5 30L30 26.5M33.5 30L30 33.5"
          className="stroke-primary"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="39.5" cy="30" r="2.2" className="fill-accent-dot" />
      </svg>
      {showWordmark ? (
        <span
          className={cn(
            textSizes[size],
            'font-semibold tracking-tight text-foreground leading-none',
          )}
        >
          {APP_NAME}
        </span>
      ) : null}
    </span>
  );
}
