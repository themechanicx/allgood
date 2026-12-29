'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { StoryGroupDTO, StoryViewerDTO } from '@chat/shared';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Pause,
  Play,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ChatAvatar } from '../chat/ChatAvatar';

const QUICK_REACTIONS = ['❤️', '🔥', '👏', '😂', '😮'];
const STORY_DURATION_MS = 6000;
const TICK_MS = 100;

interface StoryViewerModalProps {
  group: StoryGroupDTO | null;
  allGroups?: StoryGroupDTO[];
  meId: string;
  onSelectGroup?: (authorId: string) => void;
  onClose: () => void;
  onMutated: () => void;
}

export function StoryViewerModal({
  group,
  allGroups = [],
  meId,
  onSelectGroup,
  onClose,
  onMutated,
}: StoryViewerModalProps) {
  const router = useRouter();
  const [idx, setIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [viewers, setViewers] = useState<StoryViewerDTO[] | null>(null);
  const [floatingEmoji, setFloatingEmoji] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const story = group?.stories[idx] ?? null;
  const isOwn = story?.author.id === meId;
  const isPaused = paused || Boolean(replyText) || Boolean(viewers);

  const goNext = useCallback(() => {
    if (!group) return;
    if (idx < group.stories.length - 1) {
      setIdx((i) => i + 1);
      setProgress(0);
      return;
    }
    const groupIdx = allGroups.findIndex((g) => g.author.id === group.author.id);
    if (groupIdx >= 0 && groupIdx < allGroups.length - 1 && onSelectGroup) {
      onSelectGroup(allGroups[groupIdx + 1]!.author.id);
      return;
    }
    onClose();
  }, [group, idx, allGroups, onSelectGroup, onClose]);

  const goPrev = useCallback(() => {
    if (!group) return;
    if (idx > 0) {
      setIdx((i) => i - 1);
      setProgress(0);
      return;
    }
    const groupIdx = allGroups.findIndex((g) => g.author.id === group.author.id);
    if (groupIdx > 0 && onSelectGroup) {
      onSelectGroup(allGroups[groupIdx - 1]!.author.id);
    }
  }, [group, idx, allGroups, onSelectGroup]);

  useEffect(() => {
    setIdx(0);
    setProgress(0);
    setViewers(null);
    setReplyText('');
    setPaused(false);
  }, [group?.author.id]);

  useEffect(() => {
    if (!story) return;
    setProgress(0);
    setViewers(null);
    if (!isOwn) {
      void apiFetch(`/api/stories/${encodeURIComponent(story.id)}/view`, { method: 'POST' }).catch(
        () => undefined,
      );
    }
  }, [story?.id, isOwn]);

  // Optional synthesized ambient loop for built-in Status music clips.
  useEffect(() => {
    const label = story?.musicLabel;
    if (!group || !story || isPaused || !label || !['Sunset Chill', 'Lo-Fi Pulse', 'Acoustic Spark'].includes(label)) {
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AC();
      const notes =
        label === 'Sunset Chill'
          ? [261.63, 329.63, 392.0, 493.88]
          : label === 'Lo-Fi Pulse'
            ? [220.0, 261.63, 329.63, 392.0]
            : [293.66, 369.99, 440.0, 587.33];
      let step = 0;
      const timer = setInterval(() => {
        if (!ctx || ctx.state === 'closed') return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = notes[step % notes.length]!;
        gain.gain.setValueAtTime(0.001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.04, ctx.currentTime + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.75);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.8);
        step += 1;
      }, 900);
      return () => {
        clearInterval(timer);
        void ctx?.close().catch(() => undefined);
      };
    } catch {
      return undefined;
    }
  }, [group, story, isPaused]);

  // Auto-advance timer (6s per slide; pauses on hold, reply typing, viewers drawer, video/audio, or Pause button)
  useEffect(() => {
    if (!group || !story || isPaused || story.kind === 'video' || story.kind === 'audio') return;
    const timer = setInterval(() => {
      setProgress((prev) => {
        const next = prev + (TICK_MS / STORY_DURATION_MS) * 100;
        if (next >= 100) {
          setTimeout(goNext, 0);
          return 100;
        }
        return next;
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [group, story, isPaused, goNext]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!group) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [group, onClose, goNext, goPrev]);

  if (!group || !story) return null;

  const handleReact = async (emoji: string) => {
    setFloatingEmoji(emoji);
    setTimeout(() => setFloatingEmoji((cur) => (cur === emoji ? null : cur)), 900);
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

  const handleToggleMuteAuthor = async () => {
    const nextMuted = !group.muted;
    try {
      await apiFetch(`/api/stories/mute/${encodeURIComponent(group.author.id)}`, {
        method: nextMuted ? 'POST' : 'DELETE',
      });
      toast.success(nextMuted ? `Muted ${group.author.name}'s status` : `Unmuted ${group.author.name}'s status`);
      onMutated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update mute setting');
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2 backdrop-blur-sm sm:p-4"
    >
      <div className="relative flex h-[min(680px,94dvh)] w-full max-w-sm flex-col overflow-hidden rounded-3xl bg-neutral-950 text-white shadow-2xl">
        {/* Animated progress bars */}
        <div className="z-20 flex gap-1 px-3 pt-3">
          {group.stories.map((s, i) => (
            <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-100 ease-linear"
                style={{
                  width: i < idx ? '100%' : i === idx ? `${Math.min(100, progress)}%` : '0%',
                }}
              />
            </div>
          ))}
        </div>

        <header className="z-20 flex items-center justify-between px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <ChatAvatar
              name={group.author.name}
              seed={group.author.id}
              avatarUrl={group.author.avatarUrl}
              size="sm"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{group.author.name}</p>
              <p className="text-[11px] text-white/75">
                {story.privacy === 'close_friends' ? 'Close Friends · ' : ''}
                {story.albumName ? `${story.albumName} · ` : ''}
                {new Date(story.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-0.5">
            {story.kind !== 'video' && story.kind !== 'audio' ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume story' : 'Pause story'}
                className="size-8 text-white hover:bg-white/15"
              >
                {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
              </Button>
            ) : null}
            {isOwn ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleDelete()}
                aria-label="Delete story"
                className="size-8 text-white hover:bg-white/15"
              >
                <Trash2 className="size-4" />
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void handleToggleMuteAuthor()}
                  aria-label={group.muted ? 'Unmute status' : 'Mute status'}
                  title={group.muted ? 'Unmute status' : 'Mute status'}
                  className="size-8 text-white hover:bg-white/15"
                >
                  {group.muted ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void handleReport()}
                  aria-label="Report story"
                  className="size-8 text-white hover:bg-white/15"
                >
                  <Flag className="size-4" />
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close story viewer"
              className="size-8 text-white hover:bg-white/15"
            >
              <X className="size-4" />
            </Button>
          </div>
        </header>

        {/* Main stage with hold-to-pause + tap left/right navigation */}
        <div
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          className={cn(
            'relative flex min-h-0 flex-1 flex-col items-center justify-center bg-gradient-to-br p-5 text-center select-none',
            story.backgroundGradient,
          )}
        >
          {/* Invisible tap zones */}
          <button
            type="button"
            aria-label="Previous story"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className="absolute inset-x-auto top-0 bottom-16 left-0 z-20 w-1/3 cursor-pointer"
          />
          <button
            type="button"
            aria-label="Next story"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className="absolute inset-x-auto top-0 right-0 bottom-16 z-20 w-1/3 cursor-pointer"
          />

          {story.kind === 'image' && story.mediaUrl ? (
            <img
              src={story.mediaUrl}
              alt={story.text || 'Story media'}
              className="relative z-10 max-h-full max-w-full rounded-xl object-contain"
            />
          ) : story.kind === 'video' && story.mediaUrl ? (
            <video
              src={story.mediaUrl}
              controls
              autoPlay
              playsInline
              onEnded={goNext}
              className="relative z-20 max-h-full max-w-full rounded-xl"
            />
          ) : story.kind === 'audio' && story.mediaUrl ? (
            <div className="relative z-20 flex w-full max-w-[260px] flex-col items-center gap-3 rounded-2xl bg-black/35 p-4 backdrop-blur-sm">
              <span className="text-xs font-medium tracking-wide text-white/85 uppercase">
                Voice Status
              </span>
              <audio
                src={story.mediaUrl}
                controls
                autoPlay
                onEnded={goNext}
                className="w-full"
              />
            </div>
          ) : null}

          {story.stickerOverlay ? (
            <span className="mt-2 text-5xl drop-shadow" aria-hidden="true">
              {story.stickerOverlay}
            </span>
          ) : null}
          {story.text ? (
            <p className="mt-2 max-w-xs whitespace-pre-wrap text-xl font-semibold leading-snug drop-shadow">
              {story.text}
            </p>
          ) : null}
          {story.musicLabel ? (
            <span className="mt-3 rounded-full bg-black/40 px-3 py-1 text-xs">
              ♪ {story.musicLabel}
            </span>
          ) : null}
          {!isOwn && story.mentionedUserIds?.includes(meId) ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void apiFetch('/api/stories', {
                  method: 'POST',
                  body: JSON.stringify({
                    kind: 'text',
                    text: `Shared ${group.author.name}'s status${story.text ? `: "${story.text.slice(0, 120)}"` : ''}`,
                    backgroundGradient: story.backgroundGradient,
                    privacy: 'contacts',
                  }),
                })
                  .then(() => {
                    toast.success('Reshared to your status');
                    onMutated();
                  })
                  .catch(() => toast.error('Could not reshare status'));
              }}
              className="relative z-20 mt-3 rounded-full bg-white/20 px-3 py-1 text-[11px] font-semibold text-white hover:bg-white/30"
            >
              Reshare to my status
            </button>
          ) : null}

          {floatingEmoji ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-1/2 z-30 -translate-x-1/2 -translate-y-1/2 animate-bounce text-6xl drop-shadow-lg"
            >
              {floatingEmoji}
            </span>
          ) : null}

          {idx > 0 || allGroups.findIndex((g) => g.author.id === group.author.id) > 0 ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-black/35 p-1"
            >
              <ChevronLeft className="size-4" />
            </span>
          ) : null}
          {idx < group.stories.length - 1 ||
          allGroups.findIndex((g) => g.author.id === group.author.id) < allGroups.length - 1 ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-black/35 p-1"
            >
              <ChevronRight className="size-4" />
            </span>
          ) : null}
        </div>

        <footer className="z-20 space-y-2 border-t border-white/10 bg-black/70 px-3 py-2.5">
          {viewers ? (
            <div className="relay-scroll max-h-32 overflow-y-auto rounded-xl bg-white/10 p-2.5 text-xs">
              <p className="mb-1.5 font-semibold">Viewers ({viewers.length})</p>
              {viewers.length === 0 ? (
                <p className="text-white/70">No viewers yet.</p>
              ) : (
                viewers.map((v) => (
                  <div key={v.user.id} className="flex items-center justify-between gap-2 py-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <ChatAvatar
                        name={v.user.name}
                        seed={v.user.id}
                        avatarUrl={v.user.avatarUrl}
                        size="sm"
                      />
                      <span className="truncate font-medium">{v.user.name}</span>
                    </span>
                    <span className="shrink-0 text-white/65 tabular-nums">
                      {new Date(v.viewedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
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
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/12 py-2 text-xs font-semibold hover:bg-white/20"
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
                    className="rounded-full bg-white/10 px-2.5 py-1 text-base transition-transform hover:scale-110 hover:bg-white/25"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <form onSubmit={(e) => void handleReply(e)} className="flex items-center gap-2">
                <Input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Reply to status..."
                  className="h-9 rounded-full border-white/20 bg-white/10 px-3.5 text-xs text-white placeholder:text-white/60"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={busy || !replyText.trim()}
                  className="size-9 shrink-0 rounded-full bg-[#25D366] text-[#04241a] hover:bg-[#1ebc5a]"
                >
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
