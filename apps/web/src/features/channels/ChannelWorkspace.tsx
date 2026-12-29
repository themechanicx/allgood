'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type {
  ChannelAnalyticsDTO,
  ChannelCommentDTO,
  ChannelDTO,
  ChannelPostDTO,
  ConversationDTO,
} from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BarChart3,
  Eye,
  Flag,
  Forward,
  Loader2,
  Megaphone,
  MessageSquare,
  Mic,
  Radio,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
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
import { uploadFile } from '../chat/upload';
import { CONVERSATIONS_QUERY_KEY } from '../chat/useConversations';

const EMOJIS = ['👍', '❤️', '🔥', '🎉'];

export function ChannelWorkspace({ channelId }: { channelId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [recording, setRecording] = useState(false);
  const [forwardPost, setForwardPost] = useState<ChannelPostDTO | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const { data: conversations = [] } = useQuery<ConversationDTO[]>({
    queryKey: CONVERSATIONS_QUERY_KEY,
    queryFn: () => apiFetch<ConversationDTO[]>('/api/conversations'),
    enabled: Boolean(forwardPost),
  });

  const { data: channel, isLoading } = useQuery<ChannelDTO>({
    queryKey: ['channel', channelId],
    queryFn: () => apiFetch<ChannelDTO>(`/api/channels/${encodeURIComponent(channelId)}`),
  });
  const { data: posts = [] } = useQuery<ChannelPostDTO[]>({
    queryKey: ['channel-posts', channelId],
    queryFn: () => apiFetch<ChannelPostDTO[]>(`/api/channels/${encodeURIComponent(channelId)}/posts`),
  });
  const { data: analytics } = useQuery<ChannelAnalyticsDTO>({
    queryKey: ['channel-analytics', channelId],
    queryFn: () =>
      apiFetch<ChannelAnalyticsDTO>(`/api/channels/${encodeURIComponent(channelId)}/analytics`),
    enabled: Boolean(channel?.isAdmin && showAnalytics),
  });
  const { data: comments = [] } = useQuery<ChannelCommentDTO[]>({
    queryKey: ['channel-comments', channelId, openCommentsId],
    queryFn: () =>
      apiFetch<ChannelCommentDTO[]>(
        `/api/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(openCommentsId!)}/comments`,
      ),
    enabled: Boolean(openCommentsId),
  });

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!channel) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        <p>Channel not found.</p>
        <Link href="/chat" className="text-primary hover:underline">
          Back to chats
        </Link>
      </div>
    );
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['channel', channelId] });
    void queryClient.invalidateQueries({ queryKey: ['channel-posts', channelId] });
    void queryClient.invalidateQueries({ queryKey: ['channels'] });
  };

  const handleFollowToggle = async () => {
    try {
      await apiFetch(`/api/channels/${encodeURIComponent(channelId)}/follow`, {
        method: channel.isFollowing ? 'DELETE' : 'POST',
      });
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setPosting(true);
    try {
      await apiFetch(`/api/channels/${encodeURIComponent(channelId)}/posts`, {
        method: 'POST',
        body: JSON.stringify({ text: text.trim() }),
      });
      setText('');
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not publish post');
    } finally {
      setPosting(false);
    }
  };

  const handleReact = async (postId: string, emoji: string) => {
    try {
      await apiFetch(
        `/api/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(postId)}/react`,
        { method: 'POST', body: JSON.stringify({ emoji }) },
      );
      void apiFetch(
        `/api/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(postId)}/view`,
        { method: 'POST' },
      ).catch(() => undefined);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not react');
    }
  };

  const handleAddComment = async (e: FormEvent, postId: string) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      await apiFetch(
        `/api/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(postId)}/comments`,
        { method: 'POST', body: JSON.stringify({ text: commentText.trim() }) },
      );
      setCommentText('');
      void queryClient.invalidateQueries({ queryKey: ['channel-comments', channelId, postId] });
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not comment');
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await apiFetch(
        `/api/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(postId)}`,
        { method: 'DELETE' },
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete post');
    }
  };

  const handleToggleVoicePost = async () => {
    if (recording && recRef.current) {
      recRef.current.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Voice recording unavailable in this browser');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (chunksRef.current.length === 0) return;
        const baseMime = (rec.mimeType || 'audio/webm').split(';')[0]!;
        const ext = baseMime.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([new Blob(chunksRef.current, { type: baseMime })], `channel-voice-${Date.now()}.${ext}`, { type: baseMime });
        chunksRef.current = [];
        setPosting(true);
        void uploadFile(file, 'voice')
          .then((uploaded) =>
            apiFetch(`/api/channels/${encodeURIComponent(channelId)}/posts`, {
              method: 'POST',
              body: JSON.stringify({
                text: text.trim() || 'Voice update',
                mediaKey: uploaded.key,
                mediaMime: uploaded.mime,
                mediaName: uploaded.name,
              }),
            }),
          )
          .then(() => {
            setText('');
            refresh();
            toast.success('Voice update posted');
          })
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not post voice note'))
          .finally(() => setPosting(false));
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      toast.error('Microphone access denied');
    }
  };

  const handleLiveToggle = async () => {
    try {
      const updated = await apiFetch<ChannelDTO>(
        `/api/channels/${encodeURIComponent(channelId)}/live`,
        { method: 'POST', body: JSON.stringify({ active: !channel.liveRoomCode }) },
      );
      queryClient.setQueryData(['channel', channelId], updated);
      toast.success(updated.liveRoomCode ? 'Live broadcast started' : 'Live broadcast ended');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not toggle broadcast');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/chat"
            className="inline-flex size-9 items-center justify-center rounded-md hover:bg-accent md:hidden"
            aria-label="Back"
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
            <Megaphone className="size-4" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">{channel.title}</h1>
            <p className="truncate text-xs text-muted-foreground">
              @{channel.handle} · {channel.followerCount} followers
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {channel.isAdmin ? (
            <>
              <Button variant="outline" size="sm" onClick={() => void handleLiveToggle()}>
                <Radio className="size-3.5" />
                {channel.liveRoomCode ? 'End live' : 'Go live'}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Channel analytics"
                onClick={() => setShowAnalytics((v) => !v)}
              >
                <BarChart3 className="size-4" />
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant={channel.isFollowing ? 'outline' : 'default'}
              onClick={() => void handleFollowToggle()}
            >
              {channel.isFollowing ? 'Following' : 'Follow'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Report channel"
            onClick={() => {
              void apiFetch('/api/reports', {
                method: 'POST',
                body: JSON.stringify({
                  targetType: 'channel',
                  targetId: channel.id,
                  reason: 'inappropriate',
                  details: 'Reported from channel header',
                }),
              }).then(() => toast.success('Channel reported'));
            }}
          >
            <Flag className="size-4" />
          </Button>
        </div>
      </header>

      {channel.liveRoomCode ? (
        <div className="flex items-center justify-between border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs">
          <span className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
            <Radio className="size-3.5 animate-pulse" />
            Live broadcast room active
          </span>
          <Link href={`/room/${channel.liveRoomCode}`} className="font-semibold text-primary hover:underline">
            Join live
          </Link>
        </div>
      ) : null}

      {showAnalytics && analytics ? (
        <div className="grid grid-cols-3 gap-2 border-b border-border bg-muted/40 p-3 text-center text-xs sm:grid-cols-6">
          <div><p className="font-semibold tabular-nums">{analytics.followerCount}</p><p className="text-muted-foreground">Followers</p></div>
          <div><p className="font-semibold tabular-nums">{analytics.postsCount}</p><p className="text-muted-foreground">Posts</p></div>
          <div><p className="font-semibold tabular-nums">{analytics.totalViews}</p><p className="text-muted-foreground">Views</p></div>
          <div><p className="font-semibold tabular-nums">{analytics.avgViewsPerPost}</p><p className="text-muted-foreground">Avg/post</p></div>
          <div><p className="font-semibold tabular-nums">{analytics.totalReactions}</p><p className="text-muted-foreground">Reactions</p></div>
          <div><p className="font-semibold tabular-nums">{analytics.totalComments}</p><p className="text-muted-foreground">Comments</p></div>
        </div>
      ) : null}

      <div className="relay-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {channel.description ? (
          <p className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
            {channel.description}
          </p>
        ) : null}
        {posts.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No broadcasts yet.
          </p>
        ) : (
          posts.map((post) => (
            <article key={post.id} className="space-y-2.5 rounded-xl border border-border bg-card p-4 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-2">
                  {post.text ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{post.text}</p> : null}
                  {post.mediaUrl && post.mediaMime?.startsWith('audio/') ? (
                    <audio src={post.mediaUrl} controls className="w-full max-w-sm" />
                  ) : post.mediaUrl && post.mediaMime?.startsWith('image/') ? (
                    <img src={post.mediaUrl} alt={post.mediaName || 'Channel media'} className="max-h-72 rounded-lg object-contain" />
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    onClick={() => setForwardPost(post)}
                    aria-label="Forward post"
                  >
                    <Forward className="size-3.5" />
                  </Button>
                  {channel.isAdmin ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground hover:text-danger"
                      onClick={() => void handleDeletePost(post.id)}
                      aria-label="Delete post"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1">
                  {EMOJIS.map((emoji) => {
                    const group = post.reactions.find((r) => r.emoji === emoji);
                    const count = group?.userIds.length ?? 0;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void handleReact(post.id, emoji)}
                        className="rounded-full border border-border px-2 py-0.5 text-xs hover:bg-accent"
                      >
                        {emoji} {count > 0 ? <span className="tabular-nums">{count}</span> : null}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="size-3" /> {post.viewCount}
                  </span>
                  {channel.allowComments ? (
                    <button
                      type="button"
                      onClick={() => setOpenCommentsId(openCommentsId === post.id ? null : post.id)}
                      className="inline-flex items-center gap-1 hover:text-foreground tabular-nums"
                    >
                      <MessageSquare className="size-3" /> {post.commentCount}
                    </button>
                  ) : null}
                  <span>{new Date(post.createdAt).toLocaleDateString()}</span>
                </div>
              </div>

              {openCommentsId === post.id ? (
                <div className="space-y-2 border-t border-border pt-2.5">
                  {comments.map((c) => (
                    <div key={c.id} className="text-xs">
                      <span className="font-semibold">{c.author.name}: </span>
                      <span className="text-muted-foreground">{c.text}</span>
                    </div>
                  ))}
                  <form onSubmit={(e) => void handleAddComment(e, post.id)} className="flex gap-2">
                    <Input
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a comment…"
                      className="h-8 text-xs"
                    />
                    <Button type="submit" size="sm" className="h-8">
                      Post
                    </Button>
                  </form>
                </div>
              ) : null}
            </article>
          ))
        )}
      </div>

      {channel.isAdmin ? (
        <form onSubmit={(e) => void handleCreatePost(e)} className="flex shrink-0 items-center gap-2 border-t border-border bg-card p-3">
          <Button
            type="button"
            variant={recording ? 'destructive' : 'outline'}
            size="icon"
            aria-label={recording ? 'Stop voice update' : 'Record voice update'}
            onClick={() => void handleToggleVoicePost()}
            className="size-10 shrink-0"
          >
            {recording ? <Square className="size-4 fill-current" /> : <Mic className="size-4" />}
          </Button>
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Broadcast an update to followers…"
            className="h-10"
          />
          <Button type="submit" disabled={posting || !text.trim()} className="h-10 px-4">
            {posting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </Button>
        </form>
      ) : null}

      <Dialog open={Boolean(forwardPost)} onOpenChange={(o) => (!o ? setForwardPost(null) : undefined)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Forward update</DialogTitle>
            <DialogDescription>Send this channel update to a chat.</DialogDescription>
          </DialogHeader>
          <ul className="relay-scroll max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (!forwardPost) return;
                    const body = `📢 ${channel.title}: ${forwardPost.text || forwardPost.mediaName || 'Update'}`;
                    void import('@/lib/socket')
                      .then(({ getSocket }) => {
                        getSocket().emit(
                          'message:send',
                          {
                            conversationId: c.id,
                            clientId: crypto.randomUUID(),
                            type: 'text',
                            text: body,
                          },
                          () => undefined,
                        );
                        toast.success(`Forwarded to ${c.name || 'chat'}`);
                        setForwardPost(null);
                      });
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-accent"
                >
                  <span className="truncate font-medium">
                    {c.name || c.members[0]?.user.name || 'Chat'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
