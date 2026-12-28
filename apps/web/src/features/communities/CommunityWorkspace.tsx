'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { CommunityDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  Hash,
  Loader2,
  Megaphone,
  Plus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';

export function CommunityWorkspace({ communityId }: { communityId: string }) {
  const queryClient = useQueryClient();
  const [topicName, setTopicName] = useState('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);

  const { data: community, isLoading } = useQuery<CommunityDTO>({
    queryKey: ['community', communityId],
    queryFn: () => apiFetch<CommunityDTO>(`/api/communities/${encodeURIComponent(communityId)}`),
  });

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!community) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        <p>Community not found.</p>
        <Link href="/chat" className="text-primary hover:underline">
          Back to chats
        </Link>
      </div>
    );
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['community', communityId] });
    void queryClient.invalidateQueries({ queryKey: ['communities'] });
    void queryClient.invalidateQueries({ queryKey: ['conversations'] });
  };

  const handleCopyInvite = async () => {
    if (!community.inviteCode) return;
    await navigator.clipboard?.writeText(community.inviteCode);
    toast.success(`Invite code copied: ${community.inviteCode}`);
  };

  const handleCreateTopic = async (e: FormEvent) => {
    e.preventDefault();
    if (!topicName.trim()) return;
    setCreating(true);
    try {
      await apiFetch(`/api/communities/${encodeURIComponent(communityId)}/topics`, {
        method: 'POST',
        body: JSON.stringify({ name: topicName.trim() }),
      });
      setTopicName('');
      toast.success('Topic created');
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create topic');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinPublic = async () => {
    setJoining(true);
    try {
      const res = await apiFetch<{ status: 'joined' | 'pending' }>(
        `/api/communities/${encodeURIComponent(communityId)}/join`,
        { method: 'POST' },
      );
      toast.success(
        res.status === 'pending' ? 'Join request sent to community admins' : 'Joined community!',
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not join community');
    } finally {
      setJoining(false);
    }
  };

  const handleModeration = async (userId: string, approve: boolean) => {
    try {
      await apiFetch(
        `/api/communities/${encodeURIComponent(communityId)}/approve/${encodeURIComponent(userId)}`,
        { method: approve ? 'POST' : 'DELETE' },
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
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
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Building2 className="size-4" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">{community.name}</h1>
            <p className="truncate text-xs text-muted-foreground">
              {community.memberCount} members · {community.topics.length} topics
            </p>
          </div>
        </div>
        {!community.isMember ? (
          <Button size="sm" disabled={joining} onClick={() => void handleJoinPublic()}>
            {joining ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Join Community
          </Button>
        ) : community.inviteCode ? (
          <Button variant="outline" size="sm" onClick={() => void handleCopyInvite()}>
            <Copy className="size-3.5" />
            Invite code
          </Button>
        ) : null}
      </header>

      <div className="relay-scroll min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {community.description ? (
          <p className="text-sm text-muted-foreground">{community.description}</p>
        ) : null}

        <section className="space-y-2">
          <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Topics &amp; Announcements
          </h2>
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {community.topics.map((topic) =>
              community.isMember ? (
                <Link
                  key={topic.conversationId}
                  href={`/chat/${topic.conversationId}`}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/60"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    {topic.isAnnouncement ? (
                      <Megaphone className="size-4" />
                    ) : (
                      <Hash className="size-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{topic.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {topic.description || (topic.isAnnouncement ? 'Admin-only broadcasts' : 'Group topic chat')}
                    </p>
                  </div>
                </Link>
              ) : (
                <div
                  key={topic.conversationId}
                  className="flex items-center gap-3 px-4 py-3 opacity-70"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    {topic.isAnnouncement ? (
                      <Megaphone className="size-4" />
                    ) : (
                      <Hash className="size-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{topic.name}</p>
                    <p className="truncate text-xs text-muted-foreground">Join community to view topic</p>
                  </div>
                </div>
              ),
            )}
          </div>
        </section>

        {community.isAdmin ? (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Add topic
            </h2>
            <form onSubmit={(e) => void handleCreateTopic(e)} className="flex gap-2">
              <Input
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder="e.g. Study Notes, Releases"
                maxLength={40}
              />
              <Button type="submit" disabled={creating || !topicName.trim()}>
                {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Add
              </Button>
            </form>
          </section>
        ) : null}

        {community.isAdmin && community.pendingMembers && community.pendingMembers.length > 0 ? (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Pending join requests ({community.pendingMembers.length})
            </h2>
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {community.pendingMembers.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{u.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="icon" variant="outline" onClick={() => void handleModeration(u.id, true)} aria-label="Approve">
                      <Check className="size-4 text-emerald-600" />
                    </Button>
                    <Button size="icon" variant="outline" onClick={() => void handleModeration(u.id, false)} aria-label="Reject">
                      <X className="size-4 text-danger" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
