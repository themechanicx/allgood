'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

interface ScheduleMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialText?: string;
  silent?: boolean;
  onSchedule: (input: { text: string; scheduledFor: string; silent: boolean }) => Promise<void>;
}

function defaultDateTimeLocal(): string {
  const d = new Date(Date.now() + 15 * 60 * 1000);
  const offset = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

export function ScheduleMessageDialog({
  open,
  onOpenChange,
  initialText = '',
  silent = false,
  onSchedule,
}: ScheduleMessageDialogProps) {
  const [text, setText] = useState(initialText);
  const [when, setWhen] = useState(defaultDateTimeLocal);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setText(initialText);
      setWhen(defaultDateTimeLocal());
      setError(null);
    }
  }, [open, initialText]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !when) return;
    const parsed = new Date(when);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      setError('Pick a valid future date and time');
      return;
    }
    const iso = parsed.toISOString();
    setError(null);
    setSaving(true);
    try {
      await onSchedule({ text: trimmed, scheduledFor: iso, silent });
      setText('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not schedule message');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setText(initialText);
          setWhen(defaultDateTimeLocal());
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Schedule message</DialogTitle>
          <DialogDescription>allgood? will deliver this message automatically.</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="schedule-text" className="text-xs font-medium text-muted-foreground">
              Message
            </label>
            <Input
              id="schedule-text"
              name="scheduleText"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              placeholder="Write your message…"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="schedule-when" className="text-xs font-medium text-muted-foreground">
              Send at
            </label>
            <Input
              id="schedule-when"
              name="scheduledFor"
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              required
            />
          </div>

          {error ? (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !text.trim() || !when}>
              {saving ? 'Scheduling…' : 'Schedule'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
