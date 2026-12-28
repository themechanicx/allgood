'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { StoryGroupDTO, StoryViewerDTO } from '@chat/shared';
import { ChevronLeft, ChevronRight, Eye, Flag, Send, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ChatAvatar } from '../chat/ChatAvatar';

const QUICK_REACTIONS = ['❤️', '🔥', '👏', '😂', '😮'];

interface StoryViewerModalProps {
  group: StoryGroupDTO | null;
  meId: string;
  onClose: () => void;
  onMutated: () => void;
}

export function StoryViewerModal({ group, meId, onClose, onMutated }: StoryViewerModalProps) {
  const router = useRouter();
  const [idx, setIdx] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [viewers, setViewers] = useState<StoryViewerDTO[] | null>(null);
  const [busy, setBusy] = useState(false);

  const story = group?.stories[idx] ?? null;
  const isOwn = story?.author.id === meId;

  useEffect(() => {
    setIdx(0);
    setViewers(null);
    setReplyText('');
  }, [group?.author.id]);

  useEffect(() => {
    if (!story) return;
    setViewers(null);
    if (!isOwn) {
      void apiFetch(`/api/stories/${encodeURIComponent(story.id)}/view`, { method: 'POST' }).catch(
        () => undefined,
      );
    }
  }, [story?.id, isOwn]);

  if (!group || !story) return null;

  const handleReact = async (emoji: string) => {
    try {
      await apiFetch(`/api/stories/${encodeURIComponent(story.id)}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      toast.success(`Reacted ${emoji}`);
      onMutated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not react');
    }
  };

  const handleReply = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ conversationId: string }>(
        `/api/stories/${encodeURIComponent(story.id)}/reply`,
        { method: 'POST', body: JSON.stringify({ text: trimmed }) },
      );
      setReplyText('');
      toast.success('Reply sent');
      onClose();
      router.push(`/chat/${res.conversationId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send reply');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadViewers = async () => {
    if (viewers) {
      setViewers(null);
      return;
    }
    try {
      const list = await apiFetch<StoryViewerDTO[]>(
        `/api/stories/${encodeURIComponent(story.id)}/viewers`,
      );
      setViewers(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load viewers');
    }
  };

  const handleDelete = async () => {
    try {
      await apiFetch(`/api/stories/${encodeURIComponent(story.id)}`, { method: 'DELETE' });
      toast.success('Story deleted');
      onMutated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete story');
    }
  };

  const handleReport = async () => {
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'story',
          targetId: story.id,
          reason: 'inappropriate',
          details: 'Reported from story viewer',
        }),
      });
      toast.success('Story reported');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not report story');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${group.author.name}'s story`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm"
    >
      <div className="relative flex h-[min(640px,92dvh)] w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-neutral-950 text-white shadow-2xl">
        <div className="flex gap-1 px-3 pt-2.5">
          {group.stories.map((s, i) => (
            <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
              <div className={cn('h-full bg-white', i <= idx ? 'w-full' : 'w-0')} />
            </div>
          ))}
        </div>

        <header className="flex items-center justify-between px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <ChatAvatar
              name={group.author.name}
              seed={group.author.id}
              avatarUrl={group.author.avatarUrl}
              size="sm"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{group.author.name}</p>
              <p className="text-[11px] text-white/70">
                {story.privacy === 'close_friends' ? 'Close Friends · ' : ''}
                {story.albumName ? `${story.albumName} · ` : ''}
                {new Date(story.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {isOwn ? (
              <Button variant="ghost" size="icon" onClick={() => void handleDelete()} aria-label="Delete story" className="size-8 text-white hover:bg-white/15">
                <Trash2 className="size-4" />
              </Button>
            ) : (
              <Button variant="ghost" size="icon" onClick={() => void handleReport()} aria-label="Report story" className="size-8 text-white hover:bg-white/15">
                <Flag className="size-4" />
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close story viewer" className="size-8 text-white hover:bg-white/15">
              <X className="size-4" />
            </Button>
          </div>
        </header>

        <div
          className={cn(
            'relative flex min-h-0 flex-1 flex-col items-center justify-center bg-gradient-to-br p-5 text-center',
            story.backgroundGradient,
          )}
        >
          {story.kind === 'image' && story.mediaUrl ? (
            <img src={story.mediaUrl} alt={story.text || 'Story media'} className="max-h-full max-w-full rounded-lg object-contain" />
          ) : story.kind === 'video' && story.mediaUrl ? (
            <video src={story.mediaUrl} controls autoPlay className="max-h-full max-w-full rounded-lg" />
          ) : null}
          {story.stickerOverlay ? (
            <span className="mt-2 text-4xl" aria-hidden="true">
              {story.stickerOverlay}
            </span>
          ) : null}
          {story.text ? (
            <p className="mt-2 max-w-xs whitespace-pre-wrap text-lg font-medium drop-shadow">
              {story.text}
            </p>
          ) : null}
          {story.musicLabel ? (
            <span className="mt-3 rounded-full bg-black/35 px-3 py-1 text-xs">♪ {story.musicLabel}</span>
          ) : null}

          {idx > 0 ? (
            <button
              type="button"
              aria-label="Previous story"
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-black/40 p-1.5 hover:bg-black/60"
            >
              <ChevronLeft className="size-4" />
            </button>
          ) : null}
          {idx < group.stories.length - 1 ? (
            <button
              type="button"
              aria-label="Next story"
              onClick={() => setIdx((i) => Math.min(group.stories.length - 1, i + 1))}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-black/40 p-1.5 hover:bg-black/60"
            >
              <ChevronRight className="size-4" />
            </button>
          ) : null}
        </div>

        <footer className="space-y-2 border-t border-white/10 bg-black/60 px-3 py-2.5">
          {viewers ? (
            <div className="max-h-28 overflow-y-auto rounded-lg bg-white/10 p-2 text-xs">
              <p className="mb-1 font-semibold">Viewers ({viewers.length})</p>
              {viewers.length === 0 ? (
                <p className="text-white/70">No viewers yet.</p>
              ) : (
                viewers.map((v) => (
                  <div key={v.user.id} className="flex items-center justify-between py-0.5">
                    <span className="truncate">{v.user.name}</span>
                    <span className="text-white/60">
                      {new Date(v.viewedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {isOwn ? (
            <button
              type="button"
              onClick={() => void handleLoadViewers()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-white/10 py-1.5 text-xs font-medium hover:bg-white/20"
            >
              <Eye className="size-3.5" />
              <span>{story.viewCount} views</span>
            </button>
          ) : (
            <>
              <div className="flex items-center justify-center gap-1.5">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void handleReact(emoji)}
                    className="rounded-full bg-white/10 px-2.5 py-1 text-sm hover:bg-white/25"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <form onSubmit={(e) => void handleReply(e)} className="flex items-center gap-2">
                <Input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Reply to story..."
                  className="h-9 border-white/20 bg-white/10 text-xs text-white placeholder:text-white/60"
                />
                <Button type="submit" size="icon" disabled={busy || !replyText.trim()} className="size-9 shrink-0">
                  <Send className="size-3.5" />
                </Button>
              </form>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
