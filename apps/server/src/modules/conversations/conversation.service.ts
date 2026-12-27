import type { ConversationDTO, ConversationMemberDTO, MessageDTO } from '@chat/shared';
import type { Types } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { PresenceService, RealtimeEmitter } from '../../realtime/types.js';
import { Message } from '../messages/message.model.js';
import {
  isDuplicateKeyError,
  parseObjectId,
  type MessageService,
} from '../messages/message.service.js';
import { User, type IUser, type UserDocument } from '../users/user.model.js';
import { Conversation, type ConversationDocument } from './conversation.model.js';

export interface ConversationServiceDeps {
  messageService: MessageService;
  emitter: RealtimeEmitter;
  presence: PresenceService;
}

export interface CreateDirectResult {
  conversation: ConversationDTO;
  created: boolean;
}

export interface ConversationService {
  canTalk(
    a: Pick<IUser, 'isDemo' | 'demoPairId'>,
    b: Pick<IUser, 'isDemo' | 'demoPairId'>,
  ): boolean;
  assertMember(conversationId: string, userId: string): Promise<ConversationDocument>;
  toDTO(conv: ConversationDocument, viewerUserId: string): Promise<ConversationDTO>;
  listForUser(userId: string): Promise<ConversationDTO[]>;
  getPeerUserIds(userId: string): Promise<string[]>;
  createDirect(actorId: string, targetUserId: string): Promise<CreateDirectResult>;
  createGroup(
    actorId: string,
    input: { name: string; memberIds: string[] },
  ): Promise<ConversationDTO>;
  renameGroup(actorId: string, conversationId: string, name: string): Promise<ConversationDTO>;
  addMembers(
    actorId: string,
    conversationId: string,
    userIds: string[],
  ): Promise<ConversationDTO>;
  removeMember(
    actorId: string,
    conversationId: string,
    targetUserId: string,
  ): Promise<ConversationDTO | null>;
  promoteAdmin(
    actorId: string,
    conversationId: string,
    targetUserId: string,
  ): Promise<ConversationDTO>;
}

function compareLex(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function mapLastMessage(conv: ConversationDocument): MessageDTO | null {
  if (!conv.lastMessage) return null;
  return {
    id: conv.lastMessage.id.toString(),
    conversationId: conv._id.toString(),
    senderId: conv.lastMessage.senderId ? conv.lastMessage.senderId.toString() : null,
    type: conv.lastMessage.type,
    text: conv.lastMessage.text,
    clientId: conv.lastMessage.clientId,
    createdAt: conv.lastMessage.createdAt.toISOString(),
    deliveredTo: conv.lastMessage.deliveredTo.map((id) => id.toString()),
  };
}

export function createConversationService({
  messageService,
  emitter,
  presence,
}: ConversationServiceDeps): ConversationService {
  function canTalk(
    a: Pick<IUser, 'isDemo' | 'demoPairId'>,
    b: Pick<IUser, 'isDemo' | 'demoPairId'>,
  ): boolean {
    if (!a.isDemo && !b.isDemo) {
      return true;
    }
    if (a.isDemo && b.isDemo) {
      return (
        typeof a.demoPairId === 'string' &&
        a.demoPairId.length > 0 &&
        a.demoPairId === b.demoPairId
      );
    }
    return false;
  }

  async function assertMember(
    conversationId: string,
    userId: string,
  ): Promise<ConversationDocument> {
    const convOid = parseObjectId(conversationId, 'conversation ID');
    const userOid = parseObjectId(userId, 'user ID');
    const conv = await Conversation.findOne({ _id: convOid, 'members.userId': userOid });
    if (!conv) {
      throw new HttpError(404, 'NOT_FOUND', 'Conversation not found');
    }
    return conv;
  }

  async function computeUnreadCount(
    conv: ConversationDocument,
    viewerUserId: string,
  ): Promise<number> {
    const member = conv.members.find((m) => m.userId.toString() === viewerUserId);
    if (!member) return 0;

    const viewerOid = parseObjectId(viewerUserId, 'user ID');
    const filter: Record<string, unknown> = {
      conversationId: conv._id,
      senderId: { $ne: viewerOid },
    };
    if (member.lastReadMessageId) {
      filter._id = { $gt: member.lastReadMessageId };
    }
    return Message.countDocuments(filter);
  }

  function buildDTO(
    conv: ConversationDocument,
    usersMap: Map<string, UserDocument>,
    onlineMap: Record<string, boolean>,
    unreadCount: number,
  ): ConversationDTO {
    const members: ConversationMemberDTO[] = [];
    for (const member of conv.members) {
      const uid = member.userId.toString();
      const user = usersMap.get(uid);
      if (!user) continue;
      members.push({
        user: {
          ...user.toPublic(),
          online: Boolean(onlineMap[uid]),
        },
        role: member.role,
        lastReadMessageId: member.lastReadMessageId ? member.lastReadMessageId.toString() : null,
        joinedAt: member.joinedAt.toISOString(),
      });
    }

    return {
      id: conv._id.toString(),
      type: conv.type,
      name: conv.name ?? null,
      avatarUrl: null,
      members,
      lastMessage: mapLastMessage(conv),
      updatedAt: conv.updatedAt.toISOString(),
      unreadCount,
    };
  }

  async function toDTOsForUser(
    convs: ConversationDocument[],
    viewerUserId: string,
  ): Promise<ConversationDTO[]> {
    if (convs.length === 0) return [];

    const uniqueUserIds = new Set<string>();
    for (const conv of convs) {
      for (const member of conv.members) {
        uniqueUserIds.add(member.userId.toString());
      }
    }

    const userIdList = Array.from(uniqueUserIds);
    const [users, onlineMap, unreadCounts] = await Promise.all([
      User.find({ _id: { $in: userIdList } }).exec(),
      presence.isOnline(userIdList),
      Promise.all(convs.map((conv) => computeUnreadCount(conv, viewerUserId))),
    ]);

    const usersMap = new Map<string, UserDocument>();
    for (const user of users) {
      usersMap.set(user._id.toString(), user);
    }

    return convs.map((conv, index) => buildDTO(conv, usersMap, onlineMap, unreadCounts[index] ?? 0));
  }

  async function toDTO(conv: ConversationDocument, viewerUserId: string): Promise<ConversationDTO> {
    const [dto] = await toDTOsForUser([conv], viewerUserId);
    return dto!;
  }

  async function listForUser(userId: string): Promise<ConversationDTO[]> {
    const userOid = parseObjectId(userId, 'user ID');
    const convs = await Conversation.find({ 'members.userId': userOid })
      .sort({ updatedAt: -1 })
      .exec();
    return toDTOsForUser(convs, userId);
  }

  async function getPeerUserIds(userId: string): Promise<string[]> {
    const userOid = parseObjectId(userId, 'user ID');
    const convs = await Conversation.find({ 'members.userId': userOid })
      .select({ 'members.userId': 1 })
      .lean();

    const peers = new Set<string>();
    for (const conv of convs) {
      for (const member of conv.members) {
        const memberId = member.userId.toString();
        if (memberId !== userId) {
          peers.add(memberId);
        }
      }
    }
    return Array.from(peers);
  }

  async function createDirect(actorId: string, targetUserId: string): Promise<CreateDirectResult> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const targetOid = parseObjectId(targetUserId, 'user ID');

    if (actorId === targetUserId) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot start a direct conversation with yourself');
    }

    const [actor, target] = await Promise.all([
      User.findById(actorOid).exec(),
      User.findById(targetOid).exec(),
    ]);
    if (!actor) {
      throw new HttpError(401, 'UNAUTHORIZED', 'User not found');
    }
    if (!target) {
      throw new HttpError(404, 'NOT_FOUND', 'User not found');
    }
    if (target.isBot) {
      throw new HttpError(403, 'FORBIDDEN', 'Cannot start a direct conversation with a bot');
    }
    if (!canTalk(actor, target)) {
      throw new HttpError(403, 'FORBIDDEN', 'Cannot start a conversation with this user');
    }

    const [first, second] = [actorId, targetUserId].sort();
    const directKey = `${first}:${second}`;

    const existing = await Conversation.findOne({ directKey }).exec();
    if (existing) {
      return { conversation: await toDTO(existing, actorId), created: false };
    }

    const now = new Date();
    let created: ConversationDocument;
    try {
      created = await Conversation.create({
        type: 'direct',
        directKey,
        members: [
          { userId: actorOid, role: 'member', joinedAt: now },
          { userId: targetOid, role: 'member', joinedAt: now },
        ],
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        const concurrent = await Conversation.findOne({ directKey }).exec();
        if (concurrent) {
          return { conversation: await toDTO(concurrent, actorId), created: false };
        }
      }
      throw err;
    }

    const convId = created._id.toString();
    await emitter.joinConversation([actorId, targetUserId], convId);

    const dto = await toDTO(created, actorId);
    emitter.toUser(actorId, 'conversation:new', dto);
    emitter.toUser(targetUserId, 'conversation:new', dto);

    return { conversation: dto, created: true };
  }

  async function createGroup(
    actorId: string,
    input: { name: string; memberIds: string[] },
  ): Promise<ConversationDTO> {
    const actorOid = parseObjectId(actorId, 'user ID');
    const validatedIds = input.memberIds.map((id) => parseObjectId(id, 'member user ID').toString());
    const uniqueMemberIds = Array.from(new Set(validatedIds)).filter((id) => id !== actorId);

    if (uniqueMemberIds.length === 0) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Group must include at least one other member');
    }

    const uniqueMemberOids: Types.ObjectId[] = uniqueMemberIds.map((id) =>
      parseObjectId(id, 'member user ID'),
    );

    const [actor, targets] = await Promise.all([
      User.findById(actorOid).exec(),
      User.find({ _id: { $in: uniqueMemberOids } }).exec(),
    ]);
    if (!actor) {
      throw new HttpError(401, 'UNAUTHORIZED', 'User not found');
    }
    if (targets.length !== uniqueMemberOids.length) {
      throw new HttpError(404, 'NOT_FOUND', 'One or more users not found');
    }

    for (const target of targets) {
      if (target.isBot) {
        throw new HttpError(403, 'FORBIDDEN', 'Cannot add bot users to a group');
      }
      if (!canTalk(actor, target)) {
        throw new HttpError(403, 'FORBIDDEN', 'Cannot add user outside your pair');
      }
    }

    const now = new Date();
    const conv = await Conversation.create({
      type: 'group',
      name: input.name,
      members: [
        { userId: actorOid, role: 'admin', joinedAt: now },
        ...uniqueMemberOids.map((uid) => ({
          userId: uid,
          role: 'member' as const,
          joinedAt: now,
        })),
      ],
    });

    const convId = conv._id.toString();
    await messageService.addSystemMessage(convId, `${actor.name} created group "${input.name}"`);

    const updatedConv = (await Conversation.findById(conv._id).exec()) ?? conv;
    const allMemberIds = [actorId, ...uniqueMemberIds];
    await emitter.joinConversation(allMemberIds, convId);

    const dto = await toDTO(updatedConv, actorId);
    for (const memberId of allMemberIds) {
      emitter.toUser(memberId, 'conversation:new', dto);
    }

    return dto;
  }

  function requireGroupAdmin(conv: ConversationDocument, actorId: string, action: string): void {
    if (conv.type !== 'group') {
      throw new HttpError(400, 'BAD_REQUEST', `Only group conversations support ${action}`);
    }
    const actorMember = conv.members.find((m) => m.userId.toString() === actorId);
    if (!actorMember || actorMember.role !== 'admin') {
      throw new HttpError(403, 'FORBIDDEN', `Only group admins can ${action}`);
    }
  }

  async function renameGroup(
    actorId: string,
    conversationId: string,
    name: string,
  ): Promise<ConversationDTO> {
    const conv = await assertMember(conversationId, actorId);
    requireGroupAdmin(conv, actorId, 'rename the group');

    const actor = await User.findById(actorId).exec();
    const actorName = actor?.name ?? 'Someone';

    conv.name = name;
    await conv.save();

    const sysMsg = await messageService.addSystemMessage(
      conversationId,
      `${actorName} renamed the group to "${name}"`,
    );

    const updatedConv = (await Conversation.findById(conv._id).exec()) ?? conv;
    const dto = await toDTO(updatedConv, actorId);

    emitter.toConversation(conversationId, 'message:new', sysMsg);
    emitter.toConversation(conversationId, 'conversation:updated', dto);

    return dto;
  }

  async function addMembers(
    actorId: string,
    conversationId: string,
    userIds: string[],
  ): Promise<ConversationDTO> {
    const validatedIds = userIds.map((id) => parseObjectId(id, 'user ID').toString());
    const conv = await assertMember(conversationId, actorId);
    requireGroupAdmin(conv, actorId, 'add members');

    const existingIds = new Set(conv.members.map((m) => m.userId.toString()));
    const toAddIds = Array.from(new Set(validatedIds)).filter((id) => !existingIds.has(id));

    if (toAddIds.length === 0) {
      return toDTO(conv, actorId);
    }

    const toAddOids = toAddIds.map((id) => parseObjectId(id, 'user ID'));
    const existingOids = conv.members.map((m) => m.userId);

    const [candidates, existingUsers] = await Promise.all([
      User.find({ _id: { $in: toAddOids } }).exec(),
      User.find({ _id: { $in: existingOids } }).exec(),
    ]);

    if (candidates.length !== toAddOids.length) {
      throw new HttpError(404, 'NOT_FOUND', 'One or more users not found');
    }

    for (const candidate of candidates) {
      if (candidate.isBot) {
        throw new HttpError(403, 'FORBIDDEN', 'Cannot add bot users to a group');
      }
      for (const existingUser of existingUsers) {
        if (!canTalk(candidate, existingUser)) {
          throw new HttpError(403, 'FORBIDDEN', 'Cannot add user outside conversation scope');
        }
      }
    }

    const existingUsersMap = new Map(existingUsers.map((u) => [u._id.toString(), u]));
    const actorName = existingUsersMap.get(actorId)?.name ?? 'Someone';
    const addedNames = candidates.map((u) => u.name).join(', ');
    const now = new Date();

    for (const uid of toAddOids) {
      conv.members.push({ userId: uid, role: 'member', joinedAt: now });
    }
    await conv.save();

    const sysMsg = await messageService.addSystemMessage(
      conversationId,
      `${actorName} added ${addedNames}`,
    );

    const updatedConv = (await Conversation.findById(conv._id).exec()) ?? conv;
    await emitter.joinConversation(toAddIds, conversationId);

    const dto = await toDTO(updatedConv, actorId);
    for (const addedId of toAddIds) {
      emitter.toUser(addedId, 'conversation:new', dto);
    }
    for (const existingId of existingIds) {
      emitter.toUser(existingId, 'conversation:updated', dto);
    }
    emitter.toConversation(conversationId, 'message:new', sysMsg);

    return dto;
  }

  async function removeMember(
    actorId: string,
    conversationId: string,
    targetUserId: string,
  ): Promise<ConversationDTO | null> {
    parseObjectId(targetUserId, 'user ID');
    const conv = await assertMember(conversationId, actorId);

    if (conv.type !== 'group') {
      throw new HttpError(400, 'BAD_REQUEST', 'Only group conversations support removing members');
    }

    const isSelf = actorId === targetUserId;
    const actorMember = conv.members.find((m) => m.userId.toString() === actorId);
    if (!isSelf && (!actorMember || actorMember.role !== 'admin')) {
      throw new HttpError(403, 'FORBIDDEN', 'Only group admins can remove members');
    }

    const targetIndex = conv.members.findIndex((m) => m.userId.toString() === targetUserId);
    if (targetIndex === -1) {
      throw new HttpError(404, 'NOT_FOUND', 'Member not found in conversation');
    }

    const [actorDoc, targetDoc] = await Promise.all([
      User.findById(actorId).exec(),
      isSelf ? Promise.resolve(null) : User.findById(targetUserId).exec(),
    ]);
    const actorName = actorDoc?.name ?? 'Someone';
    const targetName = isSelf ? actorName : (targetDoc?.name ?? 'Someone');

    conv.members.splice(targetIndex, 1);

    await emitter.leaveConversation(targetUserId, conversationId);
    emitter.toUser(targetUserId, 'conversation:removed', { conversationId });

    if (conv.members.length === 0) {
      await Promise.all([
        Message.deleteMany({ conversationId: conv._id }).exec(),
        Conversation.deleteOne({ _id: conv._id }).exec(),
      ]);
      return null;
    }

    let promotedName: string | null = null;
    const hasAdmin = conv.members.some((m) => m.role === 'admin');
    if (!hasAdmin) {
      const sorted = [...conv.members].sort((a, b) => {
        const timeDiff = a.joinedAt.getTime() - b.joinedAt.getTime();
        if (timeDiff !== 0) return timeDiff;
        const idA = a._id?.toString() ?? a.userId.toString();
        const idB = b._id?.toString() ?? b.userId.toString();
        return compareLex(idA, idB);
      });
      const successor = sorted[0]!;
      successor.role = 'admin';
      const successorDoc = await User.findById(successor.userId).exec();
      promotedName = successorDoc?.name ?? 'Someone';
    }

    await conv.save();

    const leaveText = isSelf
      ? `${actorName} left the group`
      : `${actorName} removed ${targetName}`;
    const leaveMsg = await messageService.addSystemMessage(conversationId, leaveText);
    emitter.toConversation(conversationId, 'message:new', leaveMsg);

    if (promotedName !== null) {
      const promoteMsg = await messageService.addSystemMessage(
        conversationId,
        `${promotedName} is now an admin`,
      );
      emitter.toConversation(conversationId, 'message:new', promoteMsg);
    }

    const updatedConv = (await Conversation.findById(conv._id).exec()) ?? conv;
    const dto = await toDTO(updatedConv, actorId);
    emitter.toConversation(conversationId, 'conversation:updated', dto);

    return dto;
  }

  async function promoteAdmin(
    actorId: string,
    conversationId: string,
    targetUserId: string,
  ): Promise<ConversationDTO> {
    parseObjectId(targetUserId, 'user ID');
    const conv = await assertMember(conversationId, actorId);
    requireGroupAdmin(conv, actorId, 'promote admins');

    const targetMember = conv.members.find((m) => m.userId.toString() === targetUserId);
    if (!targetMember) {
      throw new HttpError(404, 'NOT_FOUND', 'Member not found in conversation');
    }

    if (targetMember.role === 'admin') {
      return toDTO(conv, actorId);
    }

    targetMember.role = 'admin';
    await conv.save();

    const [actorDoc, targetDoc] = await Promise.all([
      User.findById(actorId).exec(),
      User.findById(targetUserId).exec(),
    ]);
    const actorName = actorDoc?.name ?? 'Someone';
    const targetName = targetDoc?.name ?? 'Someone';

    const sysMsg = await messageService.addSystemMessage(
      conversationId,
      `${actorName} made ${targetName} an admin`,
    );

    const updatedConv = (await Conversation.findById(conv._id).exec()) ?? conv;
    const dto = await toDTO(updatedConv, actorId);

    emitter.toConversation(conversationId, 'message:new', sysMsg);
    emitter.toConversation(conversationId, 'conversation:updated', dto);

    return dto;
  }

  return {
    canTalk,
    assertMember,
    toDTO,
    listForUser,
    getPeerUserIds,
    createDirect,
    createGroup,
    renameGroup,
    addMembers,
    removeMember,
    promoteAdmin,
  };
}
