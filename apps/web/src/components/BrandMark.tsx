import { cn } from '@/lib/utils';

export const APP_NAME = 'Relay';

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
  sm: 'h-7 w-9',
  md: 'h-9 w-11',
  lg: 'h-12 w-15',
  xl: 'h-16 w-20',
} as const;

const textSizes = {
  sm: 'text-lg',
  md: 'text-xl',
  lg: 'text-3xl',
  xl: 'text-4xl sm:text-5xl',
} as const;

export function BrandMark({
  className,
  iconClassName,
  showWordmark = true,
  showTagline = false,
  showRegMark = true,
  variant = 'default',
  orientation = 'row',
  size = 'md',
}: BrandMarkProps) {
  const isInverted = variant === 'inverted';
  const strokeClass = isInverted
    ? 'stroke-[#E8F5EC]'
    : 'stroke-[#075E54] dark:stroke-[#E8F5EC]';
  const planeFillClass = isInverted
    ? 'fill-white stroke-[#042B26]'
    : 'fill-[#075E54] stroke-[#FAFFFB] dark:fill-white dark:stroke-[#0b141a]';
  const sparkleFillClass = isInverted
    ? 'fill-[#FDE68A]'
    : 'fill-[#075E54] dark:fill-[#FDE68A]';

  return (
    <span
      className={cn(
        'inline-flex select-none',
        orientation === 'stack' ? 'flex-col items-center gap-2 text-center' : 'items-center gap-2',
        className,
      )}
    >
      <svg
        viewBox="0 0 88 64"
        fill="none"
        aria-hidden="true"
        className={cn(iconSizes[size], 'shrink-0', iconClassName)}
      >
        {/* Globe hemisphere & meridian lines */}
        <circle
          cx="38"
          cy="31"
          r="20"
          className={strokeClass}
          strokeWidth="3.2"
          strokeDasharray="110 18"
          strokeLinecap="round"
        />
        <ellipse
          cx="38"
          cy="31"
          rx="10"
          ry="19.5"
          className={strokeClass}
          strokeWidth="2.4"
        />
        <path
          d="M19 25C25 28 51 28 57 25"
          className={strokeClass}
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <path
          d="M21 38C28 34.5 46 34.5 53 38"
          className={strokeClass}
          strokeWidth="2.1"
          strokeLinecap="round"
          opacity="0.7"
        />
        {/* Orbital relay swoosh */}
        <path
          d="M12 48C22 57 52 54 68 34"
          stroke="#25D366"
          strokeWidth="4.4"
          strokeLinecap="round"
        />
        <path
          d="M10 47C21 50 38 45 55 34"
          className={strokeClass}
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.85"
        />
        {/* Paper plane flying northeast */}
        <path
          d="M42 36L74 17L57 46L52 36.5L42 36Z"
          className={planeFillClass}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M52 36.5L74 17L57.5 39.5L52 36.5Z" fill="#25D366" />
        {/* 4-point sparkle star */}
        <path
          d="M72 6L73.6 10.4L78 12L73.6 13.6L72 18L70.4 13.6L66 12L70.4 10.4L72 6Z"
          className={sparkleFillClass}
        />
      </svg>

      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              textSizes[size],
              'font-bold tracking-tight leading-none',
              isInverted ? 'text-white' : 'text-foreground',
            )}
          >
            {APP_NAME}
            {showRegMark ? (
              <sup
                aria-hidden="true"
                className={cn(
                  'ml-0.5 text-[0.42em] font-semibold align-super',
                  isInverted ? 'text-white/75' : 'text-muted-foreground',
                )}
              >
                ®
              </sup>
            ) : null}
          </span>
          {showTagline ? (
            <span
              className={cn(
                'mt-1.5 text-xs font-medium tracking-wide',
                isInverted ? 'text-[#d3f6e0]' : 'text-muted-foreground',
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
