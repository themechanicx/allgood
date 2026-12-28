import crypto from 'node:crypto';
import type {
  CreateStoryInput,
  StoryDTO,
  StoryGroupDTO,
  StoryViewerDTO,
} from '@chat/shared';
import { HttpError } from '../../lib/errors.js';
import { assertKeyOwnedBy, type StorageService } from '../../lib/storage.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import { Channel } from '../channels/channel.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { parseObjectId, type MessageService } from '../messages/message.service.js';
import { areUsersBlocked } from '../safety/blocks.js';
import { User, type UserDocument } from '../users/user.model.js';
import { Story, type StoryDocument } from './story.model.js';

export interface StoryServiceDeps {
  storage?: StorageService;
  conversationService: ConversationService;
  messageService: MessageService;
  emitter: RealtimeEmitter;
}

export function createStoryService({
  storage,
  conversationService,
  messageService,
  emitter,
}: StoryServiceDeps) {
  async function toDTO(
    doc: StoryDocument,
    author: UserDocument,
    viewerId: string,
    mediaUrls: Map<string, string>,
    avatarUrls: Map<string, string>,
  ): Promise<StoryDTO> {
    return {
      id: doc._id.toString(),
      author: author.toPublic(author.avatarKey ? (avatarUrls.get(author.avatarKey) ?? null) : null),
      channelId: doc.channelId ? doc.channelId.toString() : null,
      kind: doc.kind,
      text: doc.text,
      backgroundGradient: doc.backgroundGradient,
      mediaUrl: doc.mediaKey ? (mediaUrls.get(doc.mediaKey) ?? null) : null,
      mediaMime: doc.mediaMime ?? null,
      stickerOverlay: doc.stickerOverlay ?? null,
      musicLabel: doc.musicLabel ?? null,
      privacy: doc.privacy,
      albumName: doc.albumName ?? null,
      viewCount: doc.viewers.length,
      viewedByMe: doc.viewers.some((v) => v.userId.toString() === viewerId),
      reactions: (doc.reactions ?? []).map((r) => ({
        emoji: r.emoji,
        userIds: r.userIds.map((id) => id.toString()),
      })),
      publishAt: doc.publishAt.toISOString(),
      expiresAt: doc.expiresAt.toISOString(),
      createdAt: doc.createdAt.toISOString(),
    };
  }

  async function listFeed(
    viewerId: string,
    opts?: { channelId?: string; album?: string },
  ): Promise<StoryGroupDTO[]> {
    const viewerOid = parseObjectId(viewerId, 'user ID');
    const now = new Date();
    const filter: Record<string, unknown> = {
      expiresAt: { $gt: now },
      $or: [{ publishAt: { $lte: now } }, { authorId: viewerOid }],
    };
    if (opts?.channelId) {
      filter.channelId = parseObjectId(opts.channelId, 'channel ID');
    } else {
      filter.channelId = null;
    }
    if (opts?.album) {
      filter.albumName = opts.album;
    }

    const docs = await Story.find(filter).sort({ createdAt: 1 }).limit(200).exec();
    if (docs.length === 0) return [];

    const authorIds = Array.from(new Set(docs.map((d) => d.authorId.toString())));
    const [authors, viewerDoc] = await Promise.all([
      User.find({ _id: { $in: authorIds } }).exec(),
      User.findById(viewerOid, { blockedUserIds: 1, isDemo: 1, demoPairId: 1 }).lean(),
    ]);
    const authorMap = new Map(authors.map((a) => [a._id.toString(), a]));

    const visibleDocs: StoryDocument[] = [];
    for (const doc of docs) {
      const aid = doc.authorId.toString();
      if (aid === viewerId) {
        visibleDocs.push(doc);
        continue;
      }
      const author = authorMap.get(aid);
      if (!author) continue;
      if (viewerDoc && !conversationService.canTalk(viewerDoc, author)) continue;
      if (viewerDoc?.blockedUserIds?.some((b) => b.toString() === aid)) continue;
      if (author.blockedUserIds?.some((b) => b.toString() === viewerId)) continue;
      if (doc.privacy === 'close_friends') {
        if (!author.closeFriendIds?.some((id) => id.toString() === viewerId)) continue;
      } else if (doc.privacy === 'contacts') {
        if (!author.contactUserIds?.some((id) => id.toString() === viewerId)) continue;
      }
      visibleDocs.push(doc);
    }

    if (visibleDocs.length === 0) return [];

    const mediaKeys = visibleDocs.map((d) => d.mediaKey).filter((k): k is string => Boolean(k));
    const avatarKeys = authors.map((a) => a.avatarKey).filter((k): k is string => Boolean(k));
    const [mediaUrls, avatarUrls] = await Promise.all([
      storage && mediaKeys.length > 0 ? storage.getDownloadUrls(mediaKeys) : Promise.resolve(new Map<string, string>()),
      storage && avatarKeys.length > 0 ? storage.getDownloadUrls(avatarKeys) : Promise.resolve(new Map<string, string>()),
    ]);

    const grouped = new Map<string, StoryGroupDTO>();
    for (const doc of visibleDocs) {
      const aid = doc.authorId.toString();
      const author = authorMap.get(aid);
      if (!author) continue;
      const dto = await toDTO(doc, author, viewerId, mediaUrls, avatarUrls);
      const existing = grouped.get(aid);
      if (existing) {
        existing.stories.push(dto);
        if (!dto.viewedByMe && aid !== viewerId) existing.hasUnviewed = true;
      } else {
        grouped.set(aid, {
          author: dto.author,
          stories: [dto],
          hasUnviewed: !dto.viewedByMe && aid !== viewerId,
        });
      }
    }

    return Array.from(grouped.values()).sort((a, b) => {
      if (a.author.id === viewerId) return -1;
      if (b.author.id === viewerId) return 1;
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return 0;
    });
  }

  async function create(actorId: string, input: CreateStoryInput): Promise<StoryDTO> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const author = await User.findById(actorOid).exec();
    if (!author) throw new HttpError(404, 'NOT_FOUND', 'User not found');

    if (input.mediaKey) {
      assertKeyOwnedBy(input.mediaKey, actorId, 'attachment');
    }

    let channelOid = null;
    if (input.channelId) {
      channelOid = parseObjectId(input.channelId, 'channel ID');
      const ch = await Channel.findById(channelOid, { adminIds: 1 }).lean();
      if (!ch || !ch.adminIds.some((id) => id.toString() === actorId)) {
        throw new HttpError(403, 'FORBIDDEN', 'Only channel admins can post channel stories');
      }
    }

    const publishAt = input.publishAt ? new Date(input.publishAt) : new Date();
    if (Number.isNaN(publishAt.getTime())) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid publish time');
    }
    const expiresAt = new Date(publishAt.getTime() + input.ttlHours * 60 * 60 * 1000);

    const doc = await Story.create({
      authorId: actorOid,
      channelId: channelOid,
      kind: input.kind,
      text: input.text,
      backgroundGradient: input.backgroundGradient,
      mediaKey: input.mediaKey ?? null,
      mediaMime: input.mediaMime ?? null,
      stickerOverlay: input.stickerOverlay ?? null,
      musicLabel: input.musicLabel ?? null,
      privacy: input.privacy,
      albumName: input.albumName ?? null,
      publishAt,
      expiresAt,
      viewers: [],
      reactions: [],
    });

    const [mediaUrls, avatarUrls] = await Promise.all([
      storage && doc.mediaKey ? storage.getDownloadUrls([doc.mediaKey]) : Promise.resolve(new Map<string, string>()),
      storage && author.avatarKey ? storage.getDownloadUrls([author.avatarKey]) : Promise.resolve(new Map<string, string>()),
    ]);
    return toDTO(doc, author, actorId, mediaUrls, avatarUrls);
  }

  async function markViewed(actorId: string, storyId: string): Promise<{ viewCount: number }> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const storyOid = parseObjectId(storyId, 'story ID');
    const doc = await Story.findById(storyOid).exec();
    if (!doc || doc.expiresAt.getTime() <= Date.now()) {
      throw new HttpError(404, 'NOT_FOUND', 'Story not found or expired');
    }
    if (doc.authorId.toString() !== actorId) {
      const already = doc.viewers.some((v) => v.userId.toString() === actorId);
      if (!already) {
        doc.viewers.push({ userId: actorOid, viewedAt: new Date() });
        await doc.save();
      }
    }
    return { viewCount: doc.viewers.length };
  }

  async function listViewers(actorId: string, storyId: string): Promise<StoryViewerDTO[]> {
    const storyOid = parseObjectId(storyId, 'story ID');
    const doc = await Story.findById(storyOid).lean();
    if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Story not found');
    if (doc.authorId.toString() !== actorId) {
      throw new HttpError(403, 'FORBIDDEN', 'Only the story author can view viewers');
    }
    if (doc.viewers.length === 0) return [];
    const users = await User.find({ _id: { $in: doc.viewers.map((v) => v.userId) } }).exec();
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));
    const avatarKeys = users.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
    const avatarUrls =
      storage && avatarKeys.length > 0 ? await storage.getDownloadUrls(avatarKeys) : new Map<string, string>();
    return doc.viewers
      .map((v) => {
        const u = userMap.get(v.userId.toString());
        if (!u) return null;
        return {
          user: u.toPublic(u.avatarKey ? (avatarUrls.get(u.avatarKey) ?? null) : null),
          viewedAt: v.viewedAt.toISOString(),
        };
      })
      .filter((item): item is StoryViewerDTO => item !== null)
      .sort((a, b) => b.viewedAt.localeCompare(a.viewedAt));
  }

  async function toggleReaction(actorId: string, storyId: string, emoji: string): Promise<StoryDTO> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const storyOid = parseObjectId(storyId, 'story ID');
    const doc = await Story.findById(storyOid).exec();
    if (!doc || doc.expiresAt.getTime() <= Date.now()) {
      throw new HttpError(404, 'NOT_FOUND', 'Story not found');
    }
    const existing = doc.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      const idx = existing.userIds.findIndex((id) => id.toString() === actorId);
      if (idx !== -1) {
        existing.userIds.splice(idx, 1);
        if (existing.userIds.length === 0) {
          doc.reactions = doc.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        existing.userIds.push(actorOid);
      }
    } else {
      doc.reactions.push({ emoji, userIds: [actorOid] });
    }
    doc.markModified('reactions');
    await doc.save();
    const author = await User.findById(doc.authorId).exec();
    if (!author) throw new HttpError(404, 'NOT_FOUND', 'Story author not found');
    const [mediaUrls, avatarUrls] = await Promise.all([
      storage && doc.mediaKey ? storage.getDownloadUrls([doc.mediaKey]) : Promise.resolve(new Map<string, string>()),
      storage && author.avatarKey ? storage.getDownloadUrls([author.avatarKey]) : Promise.resolve(new Map<string, string>()),
    ]);
    return toDTO(doc, author, actorId, mediaUrls, avatarUrls);
  }

  async function replyToStory(actorId: string, storyId: string, text: string) {
    const storyOid = parseObjectId(storyId, 'story ID');
    const doc = await Story.findById(storyOid).lean();
    if (!doc || doc.expiresAt.getTime() <= Date.now()) {
      throw new HttpError(404, 'NOT_FOUND', 'Story not found or expired');
    }
    const authorId = doc.authorId.toString();
    if (authorId === actorId) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot reply to your own story');
    }
    if (await areUsersBlocked(actorId, authorId)) {
      throw new HttpError(403, 'BLOCKED', 'Cannot reply to a blocked user');
    }
    const { conversation } = await conversationService.createDirect(actorId, authorId);
    const snippet = doc.text ? ` "${doc.text.slice(0, 60)}"` : '';
    const { message } = await messageService.create({
      conversationId: conversation.id,
      senderId: actorId,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: `Replied to your story${snippet}: ${text}`,
    });
    emitter.toConversation(conversation.id, 'message:new', message);
    return { conversationId: conversation.id, message };
  }

  async function remove(actorId: string, storyId: string): Promise<void> {
    const storyOid = parseObjectId(storyId, 'story ID');
    const doc = await Story.findById(storyOid).exec();
    if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Story not found');
    if (doc.authorId.toString() !== actorId) {
      throw new HttpError(403, 'FORBIDDEN', 'You can only delete your own stories');
    }
    if (doc.mediaKey && storage) {
      await storage.deleteKeys([doc.mediaKey]).catch(() => undefined);
    }
    await Story.deleteOne({ _id: doc._id }).exec();
  }

  return {
    listFeed,
    create,
    markViewed,
    listViewers,
    toggleReaction,
    replyToStory,
    remove,
  };
}

export type StoryService = ReturnType<typeof createStoryService>;
