'use client';

import { Check, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  APP_THEME_OPTIONS,
  usePreferencesStore,
  type AppThemeId,
} from '@/stores/preferences';

interface ThemePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ThemePickerDialog({ open, onOpenChange }: ThemePickerDialogProps) {
  const appTheme = usePreferencesStore((s) => s.appTheme);
  const hasExplicitTheme = usePreferencesStore((s) => s.hasExplicitTheme);
  const setAppTheme = usePreferencesStore((s) => s.setAppTheme);
  const { setTheme, resolvedTheme } = useTheme();

  const activeId: AppThemeId = hasExplicitTheme
    ? appTheme
    : resolvedTheme === 'dark'
      ? 'executive-dark'
      : 'executive-charcoal';

  const handleSelect = (id: AppThemeId, mode: 'light' | 'dark') => {
    setAppTheme(id);
    setTheme(mode);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Appearance &amp; Themes</DialogTitle>
          <DialogDescription>
            Choose an executive allgood? palette. Your selection applies immediately across desktop and
            mobile.
          </DialogDescription>
        </DialogHeader>

        <div className="relay-scroll grid max-h-[65vh] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {APP_THEME_OPTIONS.map((opt) => {
            const active = activeId === opt.id;
            const [surface, rail, primary, bubbleOut] = opt.swatches;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelect(opt.id, opt.mode)}
                className={cn(
                  'group flex flex-col gap-2 rounded-2xl border p-2.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-ring',
                  active
                    ? 'border-primary bg-accent/60 ring-1 ring-primary/30'
                    : 'border-border bg-card hover:border-primary/40 hover:bg-muted/50',
                )}
              >
                {/* Miniature 3-pane executive theme preview */}
                <div
                  className="flex h-16 w-full overflow-hidden rounded-xl border border-black/10 shadow-xs"
                  style={{ backgroundColor: surface }}
                >
                  <div
                    className="flex w-7 shrink-0 flex-col items-center gap-1.5 border-r border-black/10 py-2"
                    style={{ backgroundColor: rail }}
                  >
                    <span
                      className="h-2 w-4 rounded-full"
                      style={{ backgroundColor: primary }}
                    />
                    <span className="h-1.5 w-3.5 rounded-full bg-current opacity-20" />
                    <span className="h-1.5 w-3.5 rounded-full bg-current opacity-20" />
                  </div>
                  <div className="flex w-12 shrink-0 flex-col gap-1.5 border-r border-black/10 p-1.5">
                    <span
                      className="h-2 w-full rounded-sm opacity-25"
                      style={{ backgroundColor: primary }}
                    />
                    <span className="h-2 w-4/5 rounded-sm bg-slate-400/30" />
                    <span className="h-2 w-full rounded-sm bg-slate-400/20" />
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-1.5">
                    <span className="h-2.5 w-3/4 rounded-md rounded-tl-xs bg-slate-400/25" />
                    <span
                      className="ml-auto h-3 w-4/5 rounded-md rounded-tr-xs"
                      style={{ backgroundColor: bubbleOut }}
                    />
                    <span className="h-2 w-full rounded-full bg-slate-400/20" />
                  </div>
                </div>

                <div className="flex items-start justify-between gap-2 px-0.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-foreground">{opt.label}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{opt.description}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {opt.mode === 'dark' ? (
                        <Moon className="size-2.5" aria-hidden="true" />
                      ) : (
                        <Sun className="size-2.5" aria-hidden="true" />
                      )}
                      {opt.mode === 'dark' ? 'Dark' : 'Light'}
                    </span>
                    {active ? (
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-3" aria-hidden="true" />
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
