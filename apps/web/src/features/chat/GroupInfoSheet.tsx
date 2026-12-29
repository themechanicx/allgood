'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ConversationDTO, PublicUser } from '@chat/shared';
import {
  Camera,
  Check,
  Copy,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pencil,
  Search,
  Shield,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { CONVERSATIONS_QUERY_KEY } from './useConversations';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { ChatAvatar } from './ChatAvatar';
import {
  useAddGroupMembers,
  usePromoteGroupAdmin,
  useRemoveGroupMember,
  useRenameGroup,
} from './useConversations';
import { uploadFile } from './upload';
import { useUserSearch } from './useUserSearch';

interface GroupInfoSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversation: ConversationDTO;
  meId: string;
}

export function GroupInfoSheet({
  open,
  onOpenChange,
  conversation,
  meId,
}: GroupInfoSheetProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const meMember = conversation.members.find((m) => m.user.id === meId);
  const isAdmin = meMember?.role === 'admin';

  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(conversation.name ?? '');
  const [showAddMember, setShowAddMember] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const renameGroup = useRenameGroup(conversation.id);
  const addMembers = useAddGroupMembers(conversation.id);
  const removeMember = useRemoveGroupMember(conversation.id);
  const promoteAdmin = usePromoteGroupAdmin(conversation.id);

  const { results, isSearching, error: searchError } = useUserSearch(
    searchQuery,
    open && isAdmin && showAddMember,
  );

  useEffect(() => {
    if (!open) {
      setIsEditingName(false);
      setShowAddMember(false);
      setSearchQuery('');
      setConfirmingLeave(false);
    }
    setDraftName(conversation.name ?? '');
  }, [conversation.name, open]);

  const memberIds = new Set(conversation.members.map((m) => m.user.id));
  const addCandidates = results.filter((u) => !memberIds.has(u.id));

  const sortedMembers = [...conversation.members]
    .filter((m) => {
      const q = memberFilter.trim().toLowerCase();
      if (!q) return true;
      return (
        m.user.name.toLowerCase().includes(q) ||
        (m.user.username ?? '').toLowerCase().includes(q) ||
        (m.customTag ?? '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
    if (a.user.id === meId) return -1;
    if (b.user.id === meId) return 1;
    if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
    return a.user.name.localeCompare(b.user.name);
  });

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    if (trimmed === (conversation.name ?? '').trim()) {
      setIsEditingName(false);
      return;
    }
    try {
      await renameGroup.mutateAsync({ name: trimmed });
      setIsEditingName(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not rename group');
    }
  };

  const handleAddMember = async (person: PublicUser) => {
    try {
      await addMembers.mutateAsync({ userIds: [person.id] });
      setSearchQuery('');
      toast.success(`Added ${person.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add member');
    }
  };

  const handleMakeAdmin = async (userId: string, name: string) => {
    try {
      await promoteAdmin.mutateAsync(userId);
      toast.success(`${name} is now an admin`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not promote member');
    }
  };

  const handleRemoveMember = async (userId: string, name: string) => {
    try {
      await removeMember.mutateAsync(userId);
      toast.success(`Removed ${name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove member');
    }
  };

  const handleLeaveGroup = async () => {
    try {
      await removeMember.mutateAsync(meId);
      onOpenChange(false);
      router.replace('/chat');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not leave group');
    }
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const uploaded = await uploadFile(file, 'avatar');
      await renameGroup.mutateAsync({ avatarKey: uploaded.key });
      toast.success('Group icon updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update group icon');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const title = conversation.name?.trim() || 'Untitled group';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-sm flex-col border-l border-border bg-card text-card-foreground shadow-xl focus:outline-none">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
            <DialogPrimitive.Title className="text-base font-semibold tracking-tight text-foreground">
              Group info
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              Manage group name, members, and membership.
            </DialogPrimitive.Description>
            <DialogPrimitive.Close
              aria-label="Close group info"
              className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X className="size-5" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          <div className="relay-scroll flex-1 overflow-y-auto px-5 py-6">
            <div className="flex flex-col items-center text-center">
              <div className="relative mb-3">
                <ChatAvatar
                  name={title}
                  seed={conversation.id}
                  avatarUrl={conversation.avatarUrl}
                  isGroup
                  size="lg"
                />
                {isAdmin ? (
                  <>
                    <input
                      id="group-avatar-input"
                      name="groupAvatar"
                      aria-label="Upload group icon"
                      ref={avatarInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => void handleAvatarUpload(e)}
                    />
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      aria-label="Change group icon"
                      className="absolute -right-1 -bottom-1 inline-flex size-8 items-center justify-center rounded-full border border-card bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover"
                    >
                      {uploadingAvatar ? (
                        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Camera className="size-3" aria-hidden="true" />
                      )}
                    </button>
                  </>
                ) : null}
              </div>

              {isEditingName && isAdmin ? (
                <form
                  onSubmit={(e) => void handleRename(e)}
                  className="flex w-full max-w-xs items-center gap-1.5"
                >
                  <Input
                    id="group-rename-input"
                    name="groupName"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={50}
                    autoFocus
                    aria-label="Group name"
                    className="h-9 text-base sm:text-sm"
                  />
                  <Button
                    type="submit"
                    size="icon"
                    disabled={!draftName.trim() || renameGroup.isPending}
                    aria-label="Save group name"
                    className="size-9 shrink-0"
                  >
                    {renameGroup.isPending ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Check className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setDraftName(conversation.name ?? '');
                      setIsEditingName(false);
                    }}
                    aria-label="Cancel rename"
                    className="size-9 shrink-0"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </form>
              ) : (
                <div className="flex items-center justify-center gap-1.5">
                  <h2 className="text-lg font-semibold text-foreground">{title}</h2>
                  {isAdmin ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsEditingName(true)}
                      aria-label="Rename group"
                      className="size-8 text-muted-foreground"
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              )}

              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {conversation.members.length}{' '}
                {conversation.members.length === 1 ? 'member' : 'members'}
              </p>
            </div>

            {isAdmin ? (
              <div className="mt-6">
                <Button
                  variant={showAddMember ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => {
                    setShowAddMember((prev) => !prev);
                    setSearchQuery('');
                  }}
                  className="w-full justify-center"
                >
                  <UserPlus className="size-4" aria-hidden="true" />
                  {showAddMember ? 'Done adding members' : 'Add member'}
                </Button>

                {showAddMember ? (
                  <div className="mt-3 rounded-lg border border-border bg-background/60 p-3">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="group-member-search"
                        name="groupMemberSearch"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by name or email…"
                        aria-label="Search users to add"
                        autoFocus
                        className="h-9 pl-9 text-base sm:text-sm"
                      />
                    </div>

                    <div className="mt-2 max-h-40 overflow-y-auto">
                      {!searchQuery.trim() ? (
                        <p className="py-2 text-center text-xs text-muted-foreground">
                          Type to find someone to add.
                        </p>
                      ) : isSearching ? (
                        <div className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
                          <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                          Searching…
                        </div>
                      ) : searchError ? (
                        <p className="py-2 text-center text-xs text-danger">{searchError}</p>
                      ) : addCandidates.length === 0 ? (
                        <p className="py-2 text-center text-xs text-muted-foreground">
                          No new users found.
                        </p>
                      ) : (
                        <ul className="space-y-1">
                          {addCandidates.map((person) => (
                            <li key={person.id}>
                              <button
                                type="button"
                                disabled={addMembers.isPending}
                                onClick={() => void handleAddMember(person)}
                                className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                              >
                                <ChatAvatar
                                  name={person.name}
                                  seed={person.id}
                                  avatarUrl={person.avatarUrl}
                                  online={Boolean(person.online)}
                                  size="sm"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-medium text-foreground">
                                    {person.name}
                                  </span>
                                  <span className="block truncate text-xs text-muted-foreground">
                                    {person.email}
                                  </span>
                                </span>
                                <UserPlus className="size-4 shrink-0 text-primary" aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {isAdmin ? (
              <div className="mt-5 space-y-2.5 rounded-xl border border-border bg-muted/35 p-3 text-xs">
                <p className="font-semibold text-foreground">Group controls</p>
                <label className="flex items-center justify-between gap-2">
                  <span>Only admins can post</span>
                  <input
                    type="checkbox"
                    checked={Boolean(conversation.onlyAdminsCanPost)}
                    onChange={(e) => {
                      void apiFetch(`/api/conversations/${encodeURIComponent(conversation.id)}/settings`, {
                        method: 'PATCH',
                        body: JSON.stringify({ onlyAdminsCanPost: e.target.checked }),
                      })
                        .then(() => queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY }))
                        .catch((err) => toast.error(err instanceof Error ? err.message : 'Update failed'));
                    }}
                    className="size-4 accent-primary"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span>Approve new join requests</span>
                  <input
                    type="checkbox"
                    checked={Boolean(conversation.requireApproval)}
                    onChange={(e) => {
                      void apiFetch(`/api/conversations/${encodeURIComponent(conversation.id)}/settings`, {
                        method: 'PATCH',
                        body: JSON.stringify({ requireApproval: e.target.checked }),
                      })
                        .then(() => queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY }))
                        .catch((err) => toast.error(err instanceof Error ? err.message : 'Update failed'));
                    }}
                    className="size-4 accent-primary"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span>Media visibility</span>
                  <select
                    value={conversation.mediaVisibility ?? 'default'}
                    onChange={(e) => {
                      void apiFetch(`/api/conversations/${encodeURIComponent(conversation.id)}/meta`, {
                        method: 'PATCH',
                        body: JSON.stringify({ mediaVisibility: e.target.value }),
                      })
                        .then(() => queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY }))
                        .catch(() => toast.error('Could not update media visibility'));
                    }}
                    className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
                  >
                    <option value="default">Default</option>
                    <option value="yes">Always show</option>
                    <option value="no">Hide preview</option>
                  </select>
                </label>
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 flex-1 text-xs"
                    onClick={() => {
                      void apiFetch<ConversationDTO>(
                        `/api/conversations/${encodeURIComponent(conversation.id)}/settings`,
                        { method: 'PATCH', body: JSON.stringify({ rotateInviteCode: true }) },
                      )
                        .then(async (updated) => {
                          if (updated.inviteCode) {
                            await navigator.clipboard?.writeText(updated.inviteCode).catch(() => undefined);
                            toast.success(`Invite code copied: ${updated.inviteCode}`);
                          }
                          void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
                        })
                        .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not rotate code'));
                    }}
                  >
                    <Copy className="size-3" aria-hidden="true" />
                    {conversation.inviteCode ? `Rotate (${conversation.inviteCode})` : 'Generate invite code'}
                  </Button>
                </div>
                {conversation.pendingMembers && conversation.pendingMembers.length > 0 ? (
                  <div className="space-y-1.5 border-t border-border pt-2">
                    <p className="font-medium text-muted-foreground">
                      Pending approvals ({conversation.pendingMembers.length})
                    </p>
                    {conversation.pendingMembers.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{p.name}</span>
                        <div className="flex gap-1">
                          <Button
                            size="icon"
                            variant="outline"
                            className="size-6"
                            onClick={() => {
                              void apiFetch(
                                `/api/conversations/${encodeURIComponent(conversation.id)}/approve/${encodeURIComponent(p.id)}`,
                                { method: 'POST' },
                              ).then(() => queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY }));
                            }}
                          >
                            <Check className="size-3 text-emerald-600" />
                          </Button>
                          <Button
                            size="icon"
                            variant="outline"
                            className="size-6"
                            onClick={() => {
                              void apiFetch(
                                `/api/conversations/${encodeURIComponent(conversation.id)}/approve/${encodeURIComponent(p.id)}`,
                                { method: 'DELETE' },
                              ).then(() => queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY }));
                            }}
                          >
                            <X className="size-3 text-danger" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Members ({conversation.members.length})
                </h3>
                <Input
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  placeholder="Search members…"
                  className="h-7 w-36 text-xs"
                />
              </div>
              <ul className="divide-y divide-border/70">
                {sortedMembers.map((member) => {
                  const isSelf = member.user.id === meId;
                  const canManage = isAdmin && !isSelf;

                  return (
                    <li
                      key={member.user.id}
                      className="flex min-h-14 items-center gap-3 py-2"
                    >
                      <ChatAvatar
                        name={member.user.name}
                        seed={member.user.id}
                        avatarUrl={member.user.avatarUrl}
                        online={Boolean(member.user.online)}
                        size="md"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {member.user.name}
                          </span>
                          {isSelf ? (
                            <span className="text-xs text-muted-foreground">(You)</span>
                          ) : null}
                          {member.role === 'admin' ? (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[0.6875rem]">
                              Admin
                            </Badge>
                          ) : null}
                          {member.customTag ? (
                            <Badge variant="outline" className="px-1.5 py-0 text-[0.65rem] text-primary">
                              {member.customTag}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {member.user.online
                            ? 'Online'
                            : member.user.email || (member.user.isGuest ? 'Guest' : 'Offline')}
                        </p>
                      </div>

                      {canManage || isSelf ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Manage ${member.user.name}`}
                              className="size-9 shrink-0 text-muted-foreground"
                            >
                              <MoreHorizontal className="size-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onSelect={() => {
                                const next = window.prompt(
                                  `Custom tag for ${member.user.name} (e.g. Designer, Host). Leave blank to clear:`,
                                  member.customTag ?? '',
                                );
                                if (next === null) return;
                                void apiFetch(
                                  `/api/conversations/${encodeURIComponent(conversation.id)}/members/${encodeURIComponent(member.user.id)}/tag`,
                                  { method: 'PATCH', body: JSON.stringify({ tag: next.trim() || null }) },
                                )
                                  .then(() => {
                                    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
                                    toast.success('Member tag updated');
                                  })
                                  .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed'));
                              }}
                            >
                              <Pencil className="size-4 text-primary" aria-hidden="true" />
                              Edit role tag
                            </DropdownMenuItem>
                            {canManage && member.role !== 'admin' ? (
                              <DropdownMenuItem
                                disabled={promoteAdmin.isPending}
                                onSelect={() =>
                                  void handleMakeAdmin(member.user.id, member.user.name)
                                }
                              >
                                <Shield className="size-4 text-primary" aria-hidden="true" />
                                Make admin
                              </DropdownMenuItem>
                            ) : null}
                            {canManage ? (
                              <DropdownMenuItem
                                disabled={removeMember.isPending}
                                onSelect={() =>
                                  void handleRemoveMember(member.user.id, member.user.name)
                                }
                                className="text-danger focus:text-danger"
                              >
                                <UserMinus className="size-4" aria-hidden="true" />
                                Remove
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <div className="shrink-0 border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {confirmingLeave ? (
              <div className="grid gap-2">
                <p className="text-center text-xs text-muted-foreground">
                  Leave <span className="font-medium text-foreground">{title}</span>?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmingLeave(false)}
                    disabled={removeMember.isPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => void handleLeaveGroup()}
                    disabled={removeMember.isPending}
                  >
                    {removeMember.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    Confirm leave
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="destructive"
                className="w-full justify-center"
                onClick={() => setConfirmingLeave(true)}
              >
                <LogOut className="size-4" aria-hidden="true" />
                Leave group
              </Button>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
