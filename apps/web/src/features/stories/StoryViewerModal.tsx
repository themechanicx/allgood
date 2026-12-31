'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import type { StoryGroupDTO, StoryViewerDTO } from '@chat/shared';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Maximize2,
  Minimize2,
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
  const [isFullscreen, setIsFullscreen] = useState(false);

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

  // Lock background scroll while full-screen status viewer is open
  useEffect(() => {
    if (!group || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [group]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  };

  if (!group || !story || typeof document === 'undefined') return null;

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

  const isMediaStory =
    (story.kind === 'image' || story.kind === 'video') && Boolean(story.mediaUrl);
  const canGoPrev = idx > 0 || allGroups.findIndex((g) => g.author.id === group.author.id) > 0;
  const canGoNext =
    idx < group.stories.length - 1 ||
    allGroups.findIndex((g) => g.author.id === group.author.id) < allGroups.length - 1;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${group.author.name}'s story`}
      className="fixed inset-0 z-[70] flex h-dvh w-screen flex-col overflow-hidden bg-black text-white"
    >
      {/* Full-bleed edge-to-edge stage with hold-to-pause + tap left/right navigation */}
      <div
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerLeave={() => setPaused(false)}
        onPointerCancel={() => setPaused(false)}
        className={cn(
          'relative flex h-full w-full flex-1 flex-col items-center justify-center text-center select-none',
          isMediaStory ? 'bg-black' : cn('bg-gradient-to-br px-6', story.backgroundGradient),
        )}
      >
        {/* Invisible left/right 1/3 tap zones */}
        <button
          type="button"
          aria-label="Previous story"
          onClick={(e) => {
            e.stopPropagation();
            goPrev();
          }}
          className="absolute top-20 bottom-36 left-0 z-20 w-1/3 cursor-pointer"
        />
        <button
          type="button"
          aria-label="Next story"
          onClick={(e) => {
            e.stopPropagation();
            goNext();
          }}
          className="absolute top-20 right-0 bottom-36 z-20 w-1/3 cursor-pointer"
        />

        {story.kind === 'image' && story.mediaUrl ? (
          <img
            src={story.mediaUrl}
            alt={story.text || 'Story media'}
            className="h-full w-full object-contain"
          />
        ) : story.kind === 'video' && story.mediaUrl ? (
          <video
            src={story.mediaUrl}
            controls
            autoPlay
            playsInline
            onEnded={goNext}
            className="relative z-20 h-full w-full object-contain"
          />
        ) : story.kind === 'audio' && story.mediaUrl ? (
          <div className="relative z-20 flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl bg-black/35 p-6 backdrop-blur-md">
            <span className="text-xs font-semibold tracking-wider text-white/85 uppercase">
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

        {!isMediaStory && story.stickerOverlay ? (
          <span className="mt-3 text-6xl drop-shadow" aria-hidden="true">
            {story.stickerOverlay}
          </span>
        ) : null}
        {!isMediaStory && story.text ? (
          <p className="mt-3 max-w-2xl whitespace-pre-wrap text-2xl font-semibold leading-snug drop-shadow sm:text-3xl">
            {story.text}
          </p>
        ) : null}
        {!isMediaStory && story.musicLabel ? (
          <span className="mt-4 rounded-full bg-black/40 px-3.5 py-1.5 text-xs backdrop-blur-sm">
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
            className={cn(
              'z-30 rounded-full bg-white/20 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-white/30',
              isMediaStory ? 'absolute top-24 left-1/2 -translate-x-1/2' : 'relative mt-4',
            )}
          >
            Reshare to my status
          </button>
        ) : null}

        {floatingEmoji ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 z-40 -translate-x-1/2 -translate-y-1/2 animate-bounce text-7xl drop-shadow-lg"
          >
            {floatingEmoji}
          </span>
        ) : null}

        {canGoPrev ? (
          <button
            type="button"
            aria-label="Previous story"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className="absolute top-1/2 left-3 z-30 hidden -translate-y-1/2 rounded-full bg-black/45 p-2.5 text-white backdrop-blur-sm transition-colors hover:bg-black/70 sm:inline-flex"
          >
            <ChevronLeft className="size-5" />
          </button>
        ) : null}
        {canGoNext ? (
          <button
            type="button"
            aria-label="Next story"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className="absolute top-1/2 right-3 z-30 hidden -translate-y-1/2 rounded-full bg-black/45 p-2.5 text-white backdrop-blur-sm transition-colors hover:bg-black/70 sm:inline-flex"
          >
            <ChevronRight className="size-5" />
          </button>
        ) : null}
      </div>

      {/* Floating WhatsApp-style top overlay: progress bars + author + controls */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-8 sm:px-5">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-2">
          <div className="flex gap-1">
            {group.stories.map((s, i) => (
              <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-100 ease-linear"
                  style={{
                    width: i < idx ? '100%' : i === idx ? `${Math.min(100, progress)}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          <header className="pointer-events-auto flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <ChatAvatar
                name={group.author.name}
                seed={group.author.id}
                avatarUrl={group.author.avatarUrl}
                size="sm"
              />
              <div className="min-w-0 text-left">
                <p className="truncate text-sm font-semibold drop-shadow">{group.author.name}</p>
                <p className="text-[11px] text-white/80 drop-shadow">
                  {story.privacy === 'close_friends' ? 'Close Friends · ' : ''}
                  {story.albumName ? `${story.albumName} · ` : ''}
                  {new Date(story.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {story.kind !== 'video' && story.kind !== 'audio' ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setPaused((p) => !p)}
                  aria-label={paused ? 'Resume story' : 'Pause story'}
                  className="size-9 text-white hover:bg-white/15"
                >
                  {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="hidden size-9 text-white hover:bg-white/15 sm:inline-flex"
              >
                {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </Button>
              {isOwn ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void handleDelete()}
                  aria-label="Delete story"
                  className="size-9 text-white hover:bg-white/15"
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
                    className="size-9 text-white hover:bg-white/15"
                  >
                    {group.muted ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void handleReport()}
                    aria-label="Report story"
                    className="size-9 text-white hover:bg-white/15"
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
                className="size-9 text-white hover:bg-white/15"
              >
                <X className="size-5" />
              </Button>
            </div>
          </header>
        </div>
      </div>

      {/* Floating WhatsApp-style bottom overlay: caption (for media) + reactions + reply / views */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-4 pt-10 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="pointer-events-auto mx-auto flex w-full max-w-xl flex-col gap-2.5">
          {isMediaStory && story.text ? (
            <p className="max-h-28 overflow-y-auto text-center text-sm font-medium leading-snug text-white drop-shadow sm:text-base">
              {story.text}
            </p>
          ) : null}
          {isMediaStory && story.musicLabel ? (
            <div className="flex justify-center">
              <span className="rounded-full bg-black/50 px-3 py-1 text-xs backdrop-blur-sm">
                ♪ {story.musicLabel}
              </span>
            </div>
          ) : null}

          {viewers ? (
            <div className="relay-scroll max-h-40 overflow-y-auto rounded-2xl bg-black/70 p-3 text-xs backdrop-blur-md">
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
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-white/15 py-2.5 text-xs font-semibold backdrop-blur-sm hover:bg-white/25"
            >
              <Eye className="size-4" />
              <span>{story.viewCount} views</span>
            </button>
          ) : (
            <>
              <div className="flex items-center justify-center gap-2">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void handleReact(emoji)}
                    className="rounded-full bg-white/15 px-3 py-1.5 text-lg backdrop-blur-sm transition-transform hover:scale-110 hover:bg-white/30"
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
                  className="h-10 rounded-full border-white/25 bg-black/50 px-4 text-sm text-white backdrop-blur-sm placeholder:text-white/65"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={busy || !replyText.trim()}
                  className="size-10 shrink-0 rounded-full bg-[#25D366] text-[#04241a] hover:bg-[#1ebc5a]"
                >
                  <Send className="size-4" />
                </Button>
              </form>
            </>
          )}
        </div>
      </footer>
    </div>,
    document.body,
  );
}
