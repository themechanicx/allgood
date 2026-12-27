'use client';

import { useState, type FormEvent } from 'react';
import type { PollInput } from '@chat/shared';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

interface CreatePollDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (poll: PollInput) => void;
}

export function CreatePollDialog({ open, onOpenChange, onSubmit }: CreatePollDialogProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);

  const reset = () => {
    setQuestion('');
    setOptions(['', '']);
    setAllowMultiple(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!q || cleanOpts.length < 2) return;
    onSubmit({ question: q, options: cleanOpts, allowMultiple });
    reset();
    onOpenChange(false);
  };

  const valid = question.trim().length > 0 && options.filter((o) => o.trim()).length >= 2;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create poll</DialogTitle>
          <DialogDescription>Ask a quick question in this conversation.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="poll-question" className="text-xs font-medium text-muted-foreground">
              Question
            </label>
            <Input
              id="poll-question"
              name="pollQuestion"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={200}
              placeholder="Where should we meet?"
              required
            />
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">Options</span>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <Input
                  id={`poll-option-${idx}`}
                  name={`pollOption${idx}`}
                  value={opt}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  maxLength={100}
                  placeholder={`Option ${idx + 1}`}
                />
                {options.length > 2 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove option ${idx + 1}`}
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    className="size-9 shrink-0 text-muted-foreground"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            ))}

            {options.length < 8 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOptions((prev) => [...prev, ''])}
                className="w-full"
              >
                <Plus className="size-4" aria-hidden="true" />
                Add option
              </Button>
            ) : null}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
            <input
              id="poll-allow-multiple"
              name="allowMultiple"
              type="checkbox"
              checked={allowMultiple}
              onChange={(e) => setAllowMultiple(e.target.checked)}
              className="size-4 accent-primary"
            />
            Allow multiple answers
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              Send poll
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
