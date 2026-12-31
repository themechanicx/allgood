import crypto from 'node:crypto';
import type { CommunityDTO, CreateCommunityInput, CreateTopicInput } from '@chat/shared';
import { HttpError } from '../../lib/errors.js';
import type { StorageService } from '../../lib/storage.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { parseObjectId, type MessageService } from '../messages/message.service.js';
import { User, sanitizePeerUser } from '../users/user.model.js';
import { Community, type CommunityDocument } from './community.model.js';

function escapeRegExp(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createCommunityService({
  conversationService,
  messageService,
  emitter,
  storage,
}: {
  conversationService: ConversationService;
  messageService: MessageService;
  emitter: RealtimeEmitter;
  storage?: StorageService;
}) {
  async function toDTO(comm: CommunityDocument, viewerId: string): Promise<CommunityDTO> {
    const isAdmin = comm.adminIds.some((id) => id.toString() === viewerId);
    const isMember = isAdmin || comm.memberIds.some((id) => id.toString() === viewerId);
    let pendingMembers = undefined;
    if (isAdmin && comm.pendingMemberIds.length > 0) {
      const users = await User.find({ _id: { $in: comm.pendingMemberIds } }).exec();
      const avatarKeys = users.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const avatarUrls =
        storage && avatarKeys.length > 0 ? await storage.getDownloadUrls(avatarKeys) : new Map<string, string>();
      pendingMembers = users.map((u) =>
        sanitizePeerUser(u.toPublic(u.avatarKey ? (avatarUrls.get(u.avatarKey) ?? null) : null)),
      );
    }
    return {
      id: comm._id.toString(),
      name: comm.name,
      description: comm.description,
      inviteCode: isMember ? comm.inviteCode : null,
      isPublic: comm.isPublic,
      ownerId: comm.ownerId.toString(),
      adminIds: comm.adminIds.map((id) => id.toString()),
      memberCount: comm.memberIds.length,
      isMember,
      isAdmin,
      requireApproval: comm.requireApproval,
      pendingCount: comm.pendingMemberIds.length,
      ...(isAdmin ? { pendingMembers: pendingMembers ?? [] } : {}),
      announcementConversationId: comm.announcementConversationId.toString(),
      topics: comm.topics.map((t) => ({
        conversationId: t.conversationId.toString(),
        name: t.name,
        description: t.description ?? null,
        isAnnouncement: t.isAnnouncement,
      })),
      createdAt: comm.createdAt.toISOString(),
    };
  }

  function assertAdmin(comm: CommunityDocument, actorId: string): void {
    if (!comm.adminIds.some((id) => id.toString() === actorId)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only community admins can perform this action');
    }
  }

  async function syncMemberIntoTopics(comm: CommunityDocument, userId: string): Promise<void> {
    const userOid = parseObjectId(userId, 'user ID');
    for (const topic of comm.topics) {
      const conv = await Conversation.findById(topic.conversationId).exec();
      if (!conv) continue;
      if (!conv.members.some((m) => m.userId.toString() === userId)) {
        conv.members.push({
          userId: userOid,
          role: 'member',
          lastReadMessageId: null,
          joinedAt: new Date(),
        });
        await conv.save();
        await emitter.joinConversation([userId], conv._id.toString());
        const dto = await conversationService.toDTO(conv, userId);
        emitter.toUser(userId, 'conversation:new', dto);
      }
    }
  }

  async function list(viewerId: string, q?: string): Promise<CommunityDTO[]> {
    const viewerOid = parseObjectId(viewerId, 'user ID');
    const filter: Record<string, unknown> = {
      $or: [{ memberIds: viewerOid }, { isPublic: true }],
    };
    if (q && q.trim().length > 0) {
      const rx = new RegExp(escapeRegExp(q.trim().slice(0, 60)), 'i');
      filter.$and = [{ $or: [{ name: rx }, { description: rx }] }];
    }
    const docs = await Community.find(filter).sort({ createdAt: -1 }).limit(50).exec();
    return Promise.all(docs.map((d) => toDTO(d, viewerId)));
  }

  async function create(actorId: string, input: CreateCommunityInput): Promise<CommunityDTO> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const inviteCode = crypto.randomBytes(6).toString('base64url');

    const announcementsConv = await Conversation.create({
      type: 'group',
      name: `${input.name} — Announcements`,
      onlyAdminsCanPost: true,
      topicName: 'Announcements',
      members: [{ userId: actorOid, role: 'admin', lastReadMessageId: null, joinedAt: new Date() }],
    });
    const generalConv = await Conversation.create({
      type: 'group',
      name: `${input.name} — General`,
      topicName: 'General',
      members: [{ userId: actorOid, role: 'admin', lastReadMessageId: null, joinedAt: new Date() }],
    });

    const comm = await Community.create({
      name: input.name,
      description: input.description,
      inviteCode,
      isPublic: input.isPublic,
      ownerId: actorOid,
      adminIds: [actorOid],
      memberIds: [actorOid],
      requireApproval: input.requireApproval,
      pendingMemberIds: [],
      announcementConversationId: announcementsConv._id,
      topics: [
        {
          conversationId: announcementsConv._id,
          name: 'Announcements',
          description: 'Admin broadcasts for the community',
          isAnnouncement: true,
        },
        {
          conversationId: generalConv._id,
          name: 'General',
          description: 'Open discussion topic',
          isAnnouncement: false,
        },
      ],
    });

    await Promise.all([
      Conversation.updateMany(
        { _id: { $in: [announcementsConv._id, generalConv._id] } },
        { $set: { communityId: comm._id } },
      ).exec(),
      messageService.addSystemMessage(
        announcementsConv._id.toString(),
        `Welcome to ${input.name} announcements`,
      ),
      messageService.addSystemMessage(
        generalConv._id.toString(),
        `General discussion created for ${input.name}`,
      ),
      emitter.joinConversation([actorId], announcementsConv._id.toString()),
      emitter.joinConversation([actorId], generalConv._id.toString()),
    ]);

    const [annDto, genDto] = await Promise.all([
      conversationService.toDTO(announcementsConv, actorId),
      conversationService.toDTO(generalConv, actorId),
    ]);
    emitter.toUser(actorId, 'conversation:new', annDto);
    emitter.toUser(actorId, 'conversation:new', genDto);

    return toDTO(comm, actorId);
  }

  async function getById(viewerId: string, communityId: string): Promise<CommunityDTO> {
    const comm = await Community.findById(parseObjectId(communityId, 'community ID')).exec();
    if (!comm) throw new HttpError(404, 'NOT_FOUND', 'Community not found');
    const isMember = comm.memberIds.some((id) => id.toString() === viewerId);
    if (!comm.isPublic && !isMember) {
      throw new HttpError(403, 'FORBIDDEN', 'You are not a member of this community');
    }
    return toDTO(comm, viewerId);
  }

  async function joinByInviteCode(
    actorId: string,
    inviteCode: string,
  ): Promise<{ status: 'joined' | 'pending'; community?: CommunityDTO }> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const comm = await Community.findOne({ inviteCode: inviteCode.trim() }).exec();
    if (!comm) throw new HttpError(404, 'NOT_FOUND', 'Invalid community invite link');
    const [actor, owner] = await Promise.all([
      User.findById(actorOid, { isDemo: 1, isBot: 1 }).lean(),
      User.findById(comm.ownerId, { isDemo: 1 }).lean(),
    ]);
    if (!actor || actor.isBot) throw new HttpError(403, 'FORBIDDEN', 'Bots cannot join communities');
    if (owner && actor.isDemo !== owner.isDemo) {
      throw new HttpError(403, 'FORBIDDEN', 'Cannot join this community');
    }
    if (comm.memberIds.some((id) => id.toString() === actorId)) {
      return { status: 'joined', community: await toDTO(comm, actorId) };
    }
    if (comm.requireApproval) {
      await Community.updateOne(
        { _id: comm._id },
        { $addToSet: { pendingMemberIds: actorOid } },
      ).exec();
      return { status: 'pending' };
    }
    await Community.updateOne(
      { _id: comm._id },
      { $addToSet: { memberIds: actorOid } },
    ).exec();
    await syncMemberIntoTopics(comm, actorId);
    const updated = (await Community.findById(comm._id).exec()) ?? comm;
    return { status: 'joined', community: await toDTO(updated, actorId) };
  }

  async function joinPublic(
    actorId: string,
    communityId: string,
  ): Promise<{ status: 'joined' | 'pending'; community?: CommunityDTO }> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const comm = await Community.findById(parseObjectId(communityId, 'community ID')).exec();
    if (!comm) throw new HttpError(404, 'NOT_FOUND', 'Community not found');
    const [actor, owner] = await Promise.all([
      User.findById(actorOid, { isDemo: 1, isBot: 1 }).lean(),
      User.findById(comm.ownerId, { isDemo: 1 }).lean(),
    ]);
    if (!actor || actor.isBot) throw new HttpError(403, 'FORBIDDEN', 'Bots cannot join communities');
    if (owner && actor.isDemo !== owner.isDemo) {
      throw new HttpError(403, 'FORBIDDEN', 'Cannot join this community');
    }
    if (comm.memberIds.some((id) => id.toString() === actorId)) {
      return { status: 'joined', community: await toDTO(comm, actorId) };
    }
    if (!comm.isPublic) {
      throw new HttpError(403, 'FORBIDDEN', 'Invite link required for private community');
    }
    if (comm.requireApproval) {
      await Community.updateOne(
        { _id: comm._id },
        { $addToSet: { pendingMemberIds: actorOid } },
      ).exec();
      return { status: 'pending' };
    }
    await Community.updateOne(
      { _id: comm._id },
      { $addToSet: { memberIds: actorOid } },
    ).exec();
    await syncMemberIntoTopics(comm, actorId);
    const updated = (await Community.findById(comm._id).exec()) ?? comm;
    return { status: 'joined', community: await toDTO(updated, actorId) };
  }

  async function createTopic(
    actorId: string,
    communityId: string,
    input: CreateTopicInput,
  ): Promise<CommunityDTO> {
    const comm = await Community.findById(parseObjectId(communityId, 'community ID')).exec();
    if (!comm) throw new HttpError(404, 'NOT_FOUND', 'Community not found');
    assertAdmin(comm, actorId);

    const conv = await Conversation.create({
      type: 'group',
      name: `${comm.name} — ${input.name}`,
      communityId: comm._id,
      topicName: input.name,
      members: comm.memberIds.map((uid) => ({
        userId: uid,
        role: comm.adminIds.some((aid) => aid.toString() === uid.toString()) ? 'admin' : 'member',
        lastReadMessageId: null,
        joinedAt: new Date(),
      })),
    });

    comm.topics.push({
      conversationId: conv._id,
      name: input.name,
      description: input.description ?? null,
      isAnnouncement: false,
    });
    comm.markModified('topics');
    await comm.save();
    await messageService.addSystemMessage(conv._id.toString(), `Topic "${input.name}" created`);

    for (const uid of comm.memberIds) {
      const uidHex = uid.toString();
      await emitter.joinConversation([uidHex], conv._id.toString());
      const dto = await conversationService.toDTO(conv, uidHex);
      emitter.toUser(uidHex, 'conversation:new', dto);
    }

    return toDTO(comm, actorId);
  }

  async function approveMember(
    actorId: string,
    communityId: string,
    targetUserId: string,
  ): Promise<CommunityDTO> {
    const targetOid = parseObjectId(targetUserId, 'target user ID');
    const comm = await Community.findById(parseObjectId(communityId, 'community ID')).exec();
    if (!comm) throw new HttpError(404, 'NOT_FOUND', 'Community not found');
    assertAdmin(comm, actorId);
    const isPending = comm.pendingMemberIds.some((id) => id.toString() === targetOid.toString());
    if (!isPending) {
      throw new HttpError(404, 'NOT_FOUND', 'User does not have a pending join request');
    }
    const [actor, target] = await Promise.all([
      User.findById(actorId, { isDemo: 1 }).lean(),
      User.findById(targetOid, { isDemo: 1, isBot: 1 }).lean(),
    ]);
    if (!target || target.isBot || (actor && actor.isDemo !== target.isDemo)) {
      await Community.updateOne({ _id: comm._id }, { $pull: { pendingMemberIds: targetOid } }).exec();
      throw new HttpError(403, 'FORBIDDEN', 'Cannot approve this user');
    }
    await Community.updateOne(
      { _id: comm._id },
      { $pull: { pendingMemberIds: targetOid }, $addToSet: { memberIds: targetOid } },
    ).exec();
    await syncMemberIntoTopics(comm, targetOid.toString());
    const updated = (await Community.findById(comm._id).exec()) ?? comm;
    return toDTO(updated, actorId);
  }

  async function rejectMember(
    actorId: string,
    communityId: string,
    targetUserId: string,
  ): Promise<CommunityDTO> {
    const targetOid = parseObjectId(targetUserId, 'target user ID');
    const comm = await Community.findById(parseObjectId(communityId, 'community ID')).exec();
    if (!comm) throw new HttpError(404, 'NOT_FOUND', 'Community not found');
    assertAdmin(comm, actorId);
    await Community.updateOne({ _id: comm._id }, { $pull: { pendingMemberIds: targetOid } }).exec();
    const updated = (await Community.findById(comm._id).exec()) ?? comm;
    return toDTO(updated, actorId);
  }

  return {
    list,
    create,
    getById,
    joinByInviteCode,
    joinPublic,
    createTopic,
    approveMember,
    rejectMember,
  };
}

export type CommunityService = ReturnType<typeof createCommunityService>;
