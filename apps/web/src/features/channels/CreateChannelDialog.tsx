'use client';

import { useState, type FormEvent } from 'react';
import type { ChannelDTO } from '@chat/shared';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';

interface CreateChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (channel: ChannelDTO) => void;
}

export function CreateChannelDialog({ open, onOpenChange, onCreated }: CreateChannelDialogProps) {
  const [title, setTitle] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<'general' | 'news' | 'tech' | 'sports' | 'entertainment' | 'education' | 'lifestyle'>('general');
  const [isPublic, setIsPublic] = useState(true);
  const [allowComments, setAllowComments] = useState(true);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanHandle = handle.trim().toLowerCase().replace(/^@/, '');
    if (!title.trim() || cleanHandle.length < 3) {
      toast.error('Provide a title and a 3+ character handle');
      return;
    }
    setSaving(true);
    try {
      const ch = await apiFetch<ChannelDTO>('/api/channels', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          handle: cleanHandle,
          description: description.trim(),
          category,
          isPublic,
          allowComments,
        }),
      });
      toast.success(`Channel @${ch.handle} created`);
      setTitle('');
      setHandle('');
      setDescription('');
      onOpenChange(false);
      onCreated(ch);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create channel');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New broadcast channel</DialogTitle>
          <DialogDescription>
            Share one-to-many announcements, polls, and updates with followers.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Channel name</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Product Updates"
              maxLength={60}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Handle</label>
            <Input
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="product_updates"
              maxLength={30}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What subscribers will receive"
              maxLength={300}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {(['general', 'news', 'tech', 'sports', 'entertainment', 'education', 'lifestyle'] as const).map((cat) => (
                <option key={cat} value={cat} className="capitalize">
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            Publicly discoverable
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={allowComments}
              onChange={(e) => setAllowComments(e.target.checked)}
            />
            Allow follower comments on posts
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Create channel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
