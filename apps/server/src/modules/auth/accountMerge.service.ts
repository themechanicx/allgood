import type { MergeAccountResultDTO } from '@chat/shared';
import type { Types } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { StorageService } from '../../lib/storage.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import { Bot } from '../bots/bot.model.js';
import { BusinessProfile } from '../business/business.model.js';
import { Channel } from '../channels/channel.model.js';
import { ChannelComment } from '../channels/channelComment.model.js';
import { ChannelPost } from '../channels/channelPost.model.js';
import { Community } from '../communities/community.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { DeviceKey } from '../keys/deviceKey.model.js';
import { Message } from '../messages/message.model.js';
import { parseObjectId } from '../messages/message.service.js';
import { MessageReminder } from '../messages/reminder.model.js';
import { ScheduledMessage } from '../messages/scheduledMessage.model.js';
import { MiniApp } from '../miniapps/miniApp.model.js';
import { AuditLog, recordAuditLog } from '../safety/auditLog.model.js';
import { Report } from '../safety/report.model.js';
import { Story } from '../stories/story.model.js';
import { PhoneInvite } from '../users/phoneInvite.model.js';
import { User } from '../users/user.model.js';
import { UserBackup } from '../users/userBackup.model.js';
import { RefreshToken } from './refreshToken.model.js';

function dedupIds(ids: Types.ObjectId[], exclude?: Set<string>): Types.ObjectId[] {
  const seen = new Set<string>();
  const out: Types.ObjectId[] = [];
  for (const id of ids) {
    const hex = id.toString();
    if (exclude?.has(hex) || seen.has(hex)) continue;
    seen.add(hex);
    out.push(id);
  }
  return out;
}

function replaceIdInArray(
  ids: Types.ObjectId[] | undefined,
  sourceHex: string,
  targetOid: Types.ObjectId,
): { next: Types.ObjectId[]; changed: boolean } {
  if (!ids || ids.length === 0) return { next: ids ?? [], changed: false };
  let changed = false;
  const mapped = ids.map((id) => {
    if (id.toString() === sourceHex) {
      changed = true;
      return targetOid;
    }
    return id;
  });
  return { next: changed ? dedupIds(mapped) : ids, changed };
}

async function rewriteMessagesUser(
  conversationIds: Types.ObjectId[],
  sourceOid: Types.ObjectId,
  targetOid: Types.ObjectId,
): Promise<void> {
  if (conversationIds.length === 0) return;
  const sourceHex = sourceOid.toString();

  // Reassign senderId while guaranteeing (senderId, clientId) unique index safety.
  const authored = await Message.find({
    conversationId: { $in: conversationIds },
    senderId: sourceOid,
  }).exec();
  for (const msg of authored) {
    const clash = await Message.exists({
      senderId: targetOid,
      clientId: msg.clientId,
      _id: { $ne: msg._id },
    });
    msg.senderId = targetOid;
    if (clash) {
      msg.clientId = `${msg.clientId}-m-${msg._id.toString().slice(-6)}`;
    }
    await msg.save();
  }

  // Rewrite embedded references inside the conversation messages.
  const referenced = await Message.find({
    conversationId: { $in: conversationIds },
    $or: [
      { deliveredTo: sourceOid },
      { deletedFor: sourceOid },
      { viewedBy: sourceOid },
      { 'replyTo.senderId': sourceOid },
      { 'reactions.userIds': sourceOid },
      { 'poll.options.voterIds': sourceOid },
      { 'callInfo.participantIds': sourceOid },
      { 'checklist.items.doneBy': sourceOid },
    ],
  }).exec();

  for (const msg of referenced) {
    let dirty = false;
    const deliv = replaceIdInArray(msg.deliveredTo, sourceHex, targetOid);
    if (deliv.changed) {
      msg.deliveredTo = deliv.next;
      dirty = true;
    }
    const delFor = replaceIdInArray(msg.deletedFor, sourceHex, targetOid);
    if (delFor.changed) {
      msg.deletedFor = delFor.next;
      dirty = true;
    }
    const viewed = replaceIdInArray(msg.viewedBy, sourceHex, targetOid);
    if (viewed.changed) {
      msg.viewedBy = viewed.next;
      dirty = true;
    }
    if (msg.replyTo?.senderId && msg.replyTo.senderId.toString() === sourceHex) {
      msg.replyTo.senderId = targetOid;
      dirty = true;
    }
    if (msg.reactions?.length) {
      let rChanged = false;
      for (const r of msg.reactions) {
        const res = replaceIdInArray(r.userIds, sourceHex, targetOid);
        if (res.changed) {
          r.userIds = res.next;
          rChanged = true;
        }
      }
      if (rChanged) {
        msg.markModified('reactions');
        dirty = true;
      }
    }
    if (msg.poll?.options?.length) {
      let pChanged = false;
      for (const opt of msg.poll.options) {
        const res = replaceIdInArray(opt.voterIds, sourceHex, targetOid);
        if (res.changed) {
          opt.voterIds = res.next;
          pChanged = true;
        }
      }
      if (pChanged) {
        msg.markModified('poll');
        dirty = true;
      }
    }
    if (msg.callInfo?.participantIds?.length) {
      const res = replaceIdInArray(msg.callInfo.participantIds, sourceHex, targetOid);
      if (res.changed) {
        msg.callInfo.participantIds = res.next;
        msg.markModified('callInfo');
        dirty = true;
      }
    }
    if (msg.checklist?.items?.length) {
      let cChanged = false;
      for (const item of msg.checklist.items) {
        if (item.doneBy && item.doneBy.toString() === sourceHex) {
          item.doneBy = targetOid;
          cChanged = true;
        }
      }
      if (cChanged) {
        msg.markModified('checklist');
        dirty = true;
      }
    }
    if (dirty) {
      await msg.save();
    }
  }
}

export interface MergeUserAccountsParams {
  targetUserId: string;
  sourceUserId: string;
  conversationService?: ConversationService;
  emitter?: RealtimeEmitter;
  storage?: StorageService;
}

export async function mergeUserAccounts({
  targetUserId,
  sourceUserId,
  conversationService,
  emitter,
  storage,
}: MergeUserAccountsParams): Promise<MergeAccountResultDTO> {
  const targetOid = parseObjectId(targetUserId, 'target user ID');
  const sourceOid = parseObjectId(sourceUserId, 'source user ID');
  const targetHex = targetOid.toString();
  const sourceHex = sourceOid.toString();

  if (targetHex === sourceHex) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot merge an account into itself');
  }

  const [target, source] = await Promise.all([
    User.findById(targetOid).exec(),
    User.findById(sourceOid).exec(),
  ]);
  if (!target || !source) {
    throw new HttpError(404, 'NOT_FOUND', 'Account not found');
  }
  if (
    target.isDemo ||
    target.isBot ||
    target.isGuest ||
    source.isDemo ||
    source.isBot ||
    source.isGuest
  ) {
    throw new HttpError(403, 'FORBIDDEN', 'Only real user accounts can be merged');
  }

  let mergedConversations = 0;
  let mergedMessages = 0;
  const affectedPeerIds = new Set<string>();
  const sourceConvIdsToRewrite: Types.ObjectId[] = [];

  // 1. Direct conversations involving source account
  const sourceDirectConvs = await Conversation.find({
    type: 'direct',
    'members.userId': sourceOid,
  }).exec();

  for (const srcConv of sourceDirectConvs) {
    const otherMember = srcConv.members.find((m) => m.userId.toString() !== sourceHex);
    // DM between the two duplicate accounts themselves: remove duplicate shell chat.
    if (!otherMember || otherMember.userId.toString() === targetHex) {
      await Message.deleteMany({ conversationId: srcConv._id }).exec();
      await MessageReminder.deleteMany({ conversationId: srcConv._id }).exec();
      await ScheduledMessage.deleteMany({ conversationId: srcConv._id }).exec();
      await Conversation.deleteOne({ _id: srcConv._id }).exec();
      continue;
    }

    const peerId = otherMember.userId.toString();
    affectedPeerIds.add(peerId);
    const [first, second] = [targetHex, peerId].sort();
    const newDirectKey = srcConv.isSecretChat ? `secret:${first}:${second}` : `${first}:${second}`;
    const targetConv = await Conversation.findOne({ directKey: newDirectKey }).exec();

    if (targetConv) {
      const msgCount = await Message.countDocuments({ conversationId: srcConv._id }).exec();
      mergedMessages += msgCount;
      await rewriteMessagesUser([srcConv._id], sourceOid, targetOid);

      // Unset sequence before moving into targetConv to prevent E11000 unique (conversationId, sequence) collisions.
      await Message.updateMany(
        { conversationId: srcConv._id },
        { $set: { conversationId: targetConv._id }, $unset: { sequence: 1 } },
      ).exec();
      await MessageReminder.updateMany(
        { conversationId: srcConv._id },
        { $set: { conversationId: targetConv._id } },
      ).exec();
      await ScheduledMessage.updateMany(
        { conversationId: srcConv._id },
        { $set: { conversationId: targetConv._id } },
      ).exec();

      // Reconcile lastMessage and visibility metadata.
      if (
        srcConv.lastMessage &&
        (!targetConv.lastMessage ||
          srcConv.lastMessage.createdAt.getTime() > targetConv.lastMessage.createdAt.getTime())
      ) {
        const nextDelivered = replaceIdInArray(
          srcConv.lastMessage.deliveredTo,
          sourceHex,
          targetOid,
        ).next;
        targetConv.lastMessage = {
          id: srcConv.lastMessage.id,
          senderId:
            srcConv.lastMessage.senderId?.toString() === sourceHex
              ? targetOid
              : srcConv.lastMessage.senderId,
          type: srcConv.lastMessage.type,
          text: srcConv.lastMessage.text,
          clientId: srcConv.lastMessage.clientId,
          createdAt: srcConv.lastMessage.createdAt,
          deliveredTo: nextDelivered,
          attachmentName: srcConv.lastMessage.attachmentName ?? null,
          deletedAt: srcConv.lastMessage.deletedAt ?? null,
          ephemeral: srcConv.lastMessage.ephemeral ?? null,
          silent: Boolean(srcConv.lastMessage.silent),
        };
        targetConv.markModified('lastMessage');
      }

      const srcTargetMember = srcConv.members.find((m) => m.userId.toString() === sourceHex);
      const tgtSelfMember = targetConv.members.find((m) => m.userId.toString() === targetHex);
      if (tgtSelfMember && srcTargetMember) {
        if (!srcTargetMember.hiddenAt) tgtSelfMember.hiddenAt = null;
        if (!tgtSelfMember.pinnedAt && srcTargetMember.pinnedAt) {
          tgtSelfMember.pinnedAt = srcTargetMember.pinnedAt;
        }
      }
      const tgtPeerMember = targetConv.members.find((m) => m.userId.toString() === peerId);
      if (tgtPeerMember && !otherMember.hiddenAt) {
        tgtPeerMember.hiddenAt = null;
      }
      await targetConv.save();
      await Conversation.deleteOne({ _id: srcConv._id }).exec();
      mergedConversations += 1;

      if (emitter) {
        emitter.toUser(peerId, 'conversation:removed', { conversationId: srcConv._id.toString() });
        emitter.toUser(targetHex, 'conversation:removed', { conversationId: srcConv._id.toString() });
        if (conversationService) {
          const [peerDto, targetDto] = await Promise.all([
            conversationService.toDTO(targetConv, peerId),
            conversationService.toDTO(targetConv, targetHex),
          ]);
          emitter.toUser(peerId, 'conversation:updated', peerDto);
          emitter.toUser(targetHex, 'conversation:updated', targetDto);
        }
      }
    } else {
      const msgCount = await Message.countDocuments({ conversationId: srcConv._id }).exec();
      mergedMessages += msgCount;
      for (const m of srcConv.members) {
        if (m.userId.toString() === sourceHex) {
          m.userId = targetOid;
        }
      }
      if (srcConv.lastMessage) {
        if (srcConv.lastMessage.senderId?.toString() === sourceHex) {
          srcConv.lastMessage.senderId = targetOid;
        }
        const deliv = replaceIdInArray(srcConv.lastMessage.deliveredTo, sourceHex, targetOid);
        if (deliv.changed) srcConv.lastMessage.deliveredTo = deliv.next;
        srcConv.markModified('lastMessage');
      }
      srcConv.directKey = newDirectKey;
      await srcConv.save();
      sourceConvIdsToRewrite.push(srcConv._id);
      mergedConversations += 1;

      if (emitter && conversationService) {
        const [peerDto, targetDto] = await Promise.all([
          conversationService.toDTO(srcConv, peerId),
          conversationService.toDTO(srcConv, targetHex),
        ]);
        emitter.toUser(peerId, 'conversation:updated', peerDto);
        emitter.toUser(targetHex, 'conversation:updated', targetDto);
      }
    }
  }

  // 2. Group conversations involving source account
  const sourceGroups = await Conversation.find({
    type: 'group',
    'members.userId': sourceOid,
  }).exec();

  for (const grp of sourceGroups) {
    for (const m of grp.members) {
      const id = m.userId.toString();
      if (id !== sourceHex && id !== targetHex) affectedPeerIds.add(id);
    }
    const srcMember = grp.members.find((m) => m.userId.toString() === sourceHex);
    const tgtMember = grp.members.find((m) => m.userId.toString() === targetHex);
    if (tgtMember && srcMember) {
      if (srcMember.role === 'admin') tgtMember.role = 'admin';
      grp.members = grp.members.filter((m) => m.userId.toString() !== sourceHex);
    } else if (srcMember) {
      srcMember.userId = targetOid;
    }
    if (grp.pendingMemberIds?.length) {
      grp.pendingMemberIds = replaceIdInArray(grp.pendingMemberIds, sourceHex, targetOid).next;
    }
    if (grp.lastMessage) {
      if (grp.lastMessage.senderId?.toString() === sourceHex) {
        grp.lastMessage.senderId = targetOid;
      }
      const deliv = replaceIdInArray(grp.lastMessage.deliveredTo, sourceHex, targetOid);
      if (deliv.changed) grp.lastMessage.deliveredTo = deliv.next;
      grp.markModified('lastMessage');
    }
    await grp.save();
    sourceConvIdsToRewrite.push(grp._id);
    mergedConversations += 1;
  }

  await rewriteMessagesUser(sourceConvIdsToRewrite, sourceOid, targetOid);

  // 3. Reassign related collections
  await Story.updateMany({ authorId: sourceOid }, { $set: { authorId: targetOid } }).exec();
  const reactedStories = await Story.find({
    $or: [{ 'viewers.userId': sourceOid }, { 'reactions.userIds': sourceOid }],
  }).exec();
  for (const st of reactedStories) {
    let dirty = false;
    if (st.viewers.some((v) => v.userId.toString() === sourceHex)) {
      const seen = new Set<string>();
      st.viewers = st.viewers
        .map((v) => (v.userId.toString() === sourceHex ? { userId: targetOid, viewedAt: v.viewedAt } : v))
        .filter((v) => {
          const hex = v.userId.toString();
          if (seen.has(hex)) return false;
          seen.add(hex);
          return true;
        });
      st.markModified('viewers');
      dirty = true;
    }
    if (st.reactions.some((r) => r.userIds.some((id) => id.toString() === sourceHex))) {
      for (const r of st.reactions) {
        r.userIds = replaceIdInArray(r.userIds, sourceHex, targetOid).next;
      }
      st.markModified('reactions');
      dirty = true;
    }
    if (dirty) await st.save();
  }

  // Channels
  await Channel.updateMany({ ownerId: sourceOid }, { $set: { ownerId: targetOid } }).exec();
  const channels = await Channel.find({
    $or: [{ adminIds: sourceOid }, { followerIds: sourceOid }],
  }).exec();
  for (const ch of channels) {
    ch.adminIds = replaceIdInArray(ch.adminIds, sourceHex, targetOid).next;
    ch.followerIds = replaceIdInArray(ch.followerIds, sourceHex, targetOid).next;
    await ch.save();
  }
  await ChannelPost.updateMany({ authorId: sourceOid }, { $set: { authorId: targetOid } }).exec();
  const posts = await ChannelPost.find({
    $or: [{ viewerIds: sourceOid }, { 'reactions.userIds': sourceOid }, { 'poll.options.voterIds': sourceOid }],
  }).exec();
  for (const p of posts) {
    p.viewerIds = replaceIdInArray(p.viewerIds, sourceHex, targetOid).next;
    for (const r of p.reactions) {
      r.userIds = replaceIdInArray(r.userIds, sourceHex, targetOid).next;
    }
    p.markModified('reactions');
    if (p.poll?.options?.length) {
      for (const opt of p.poll.options) {
        opt.voterIds = replaceIdInArray(opt.voterIds, sourceHex, targetOid).next;
      }
      p.markModified('poll');
    }
    await p.save();
  }
  await ChannelComment.updateMany({ authorId: sourceOid }, { $set: { authorId: targetOid } }).exec();

  // Communities
  await Community.updateMany({ ownerId: sourceOid }, { $set: { ownerId: targetOid } }).exec();
  const communities = await Community.find({
    $or: [{ adminIds: sourceOid }, { memberIds: sourceOid }, { pendingMemberIds: sourceOid }],
  }).exec();
  for (const c of communities) {
    c.adminIds = replaceIdInArray(c.adminIds, sourceHex, targetOid).next;
    c.memberIds = replaceIdInArray(c.memberIds, sourceHex, targetOid).next;
    c.pendingMemberIds = replaceIdInArray(c.pendingMemberIds, sourceHex, targetOid).next;
    await c.save();
  }

  await Promise.all([
    MessageReminder.updateMany({ userId: sourceOid }, { $set: { userId: targetOid } }).exec(),
    ScheduledMessage.updateMany({ senderId: sourceOid }, { $set: { senderId: targetOid } }).exec(),
    Bot.updateMany({ ownerId: sourceOid }, { $set: { ownerId: targetOid } }).exec(),
    MiniApp.updateMany({ ownerId: sourceOid }, { $set: { ownerId: targetOid } }).exec(),
    AuditLog.updateMany({ userId: sourceOid }, { $set: { userId: targetOid } }).exec(),
    Report.updateMany({ reporterId: sourceOid }, { $set: { reporterId: targetOid } }).exec(),
    Conversation.updateMany(
      { pendingMemberIds: sourceOid },
      { $addToSet: { pendingMemberIds: targetOid } },
    ).exec(),
  ]);
  await Conversation.updateMany(
    { pendingMemberIds: sourceOid },
    { $pull: { pendingMemberIds: sourceOid } },
  ).exec();

  // Phone invites (unique inviterId + phone)
  const targetInvites = await PhoneInvite.find({ inviterId: targetOid }, { phone: 1 }).lean();
  const targetInvitePhones = new Set(targetInvites.map((i) => i.phone));
  const sourceInvites = await PhoneInvite.find({ inviterId: sourceOid }).exec();
  for (const inv of sourceInvites) {
    if (targetInvitePhones.has(inv.phone)) {
      await PhoneInvite.deleteOne({ _id: inv._id }).exec();
    } else {
      inv.inviterId = targetOid;
      await inv.save();
    }
  }
  await PhoneInvite.updateMany(
    { acceptedUserId: sourceOid },
    { $set: { acceptedUserId: targetOid } },
  ).exec();

  // Singleton per-user docs
  const [targetBackup, sourceBackup, targetBiz, sourceBiz] = await Promise.all([
    UserBackup.exists({ userId: targetOid }),
    UserBackup.findOne({ userId: sourceOid }).exec(),
    BusinessProfile.exists({ userId: targetOid }),
    BusinessProfile.findOne({ userId: sourceOid }).exec(),
  ]);
  if (sourceBackup) {
    if (!targetBackup) {
      sourceBackup.userId = targetOid;
      await sourceBackup.save();
    } else {
      await UserBackup.deleteOne({ _id: sourceBackup._id }).exec();
    }
  }
  if (sourceBiz) {
    if (!targetBiz) {
      sourceBiz.userId = targetOid;
      await sourceBiz.save();
    } else {
      await BusinessProfile.deleteOne({ _id: sourceBiz._id }).exec();
    }
  }

  // Update other users' contacts, close friends, and block lists to point at targetOid
  const referencingUsers = await User.find({
    _id: { $nin: [targetOid, sourceOid] },
    $or: [
      { contactUserIds: sourceOid },
      { closeFriendIds: sourceOid },
      { blockedUserIds: sourceOid },
    ],
  }).exec();
  for (const u of referencingUsers) {
    u.contactUserIds = replaceIdInArray(u.contactUserIds, sourceHex, targetOid).next;
    u.closeFriendIds = replaceIdInArray(u.closeFriendIds, sourceHex, targetOid).next;
    u.blockedUserIds = replaceIdInArray(u.blockedUserIds, sourceHex, targetOid).next;
    await u.save();
  }

  // 4. Snapshot source identity fields and delete source BEFORE copying unique fields to target.
  const snap = {
    email: source.email,
    phone: source.phone,
    googleId: source.googleId,
    username: source.username,
    bio: source.bio,
    websiteLink: source.websiteLink,
    avatarKey: source.avatarKey,
    contactUserIds: [...(source.contactUserIds ?? [])],
    closeFriendIds: [...(source.closeFriendIds ?? [])],
    blockedUserIds: [...(source.blockedUserIds ?? [])],
    chatFolders: [...(source.chatFolders ?? [])],
    starredMessageIds: [...(source.starredMessageIds ?? [])],
    pushSubscriptions: [...(source.pushSubscriptions ?? [])],
    fcmTokens: [...(source.fcmTokens ?? [])],
  };

  await Promise.all([
    RefreshToken.deleteMany({ userId: sourceOid }).exec(),
    DeviceKey.deleteMany({ userId: sourceOid }).exec(),
  ]);
  await User.deleteOne({ _id: sourceOid }).exec();

  const excludeSelf = new Set([targetHex, sourceHex]);
  if (
    target.email.endsWith('@phone.relay.local') &&
    !snap.email.endsWith('@phone.relay.local')
  ) {
    target.email = snap.email;
  }
  if (!target.phone && snap.phone) target.phone = snap.phone;
  if (!target.googleId && snap.googleId) target.googleId = snap.googleId;
  if (!target.username && snap.username) target.username = snap.username;
  if (!target.bio && snap.bio) target.bio = snap.bio;
  if (!target.websiteLink && snap.websiteLink) target.websiteLink = snap.websiteLink;
  if (!target.avatarKey && snap.avatarKey) target.avatarKey = snap.avatarKey;

  target.contactUserIds = dedupIds([...target.contactUserIds, ...snap.contactUserIds], excludeSelf);
  target.closeFriendIds = dedupIds([...target.closeFriendIds, ...snap.closeFriendIds], excludeSelf);
  target.blockedUserIds = dedupIds([...target.blockedUserIds, ...snap.blockedUserIds], excludeSelf);
  target.starredMessageIds = dedupIds([...target.starredMessageIds, ...snap.starredMessageIds]);
  target.chatFolders = Array.from(new Set([...target.chatFolders, ...snap.chatFolders])).slice(0, 20);

  const subByEndpoint = new Map<string, (typeof target.pushSubscriptions)[number]>();
  for (const s of [...target.pushSubscriptions, ...snap.pushSubscriptions]) {
    if (!subByEndpoint.has(s.endpoint)) subByEndpoint.set(s.endpoint, s);
  }
  target.pushSubscriptions = Array.from(subByEndpoint.values());

  const fcmByToken = new Map<string, (typeof target.fcmTokens)[number]>();
  for (const t of [...target.fcmTokens, ...snap.fcmTokens]) {
    if (!fcmByToken.has(t.token)) fcmByToken.set(t.token, t);
  }
  target.fcmTokens = Array.from(fcmByToken.values());

  await target.save();
  await recordAuditLog(targetOid, 'account_merged', {
    mergedConversations,
    mergedMessages,
  });

  const avatarUrl =
    target.avatarKey && storage ? await storage.getDownloadUrl(target.avatarKey) : null;
  const publicUser = target.toPublic(avatarUrl);

  if (emitter) {
    emitter.toUser(targetHex, 'user:updated', publicUser);
    const peerSafeUser = {
      ...publicUser,
      email: '',
      phone: undefined,
      privacy: undefined,
      chatFolders: undefined,
    };
    for (const peerId of affectedPeerIds) {
      emitter.toUser(peerId, 'user:updated', peerSafeUser);
    }
  }

  return {
    user: publicUser,
    mergedConversations,
    mergedMessages,
  };
}
