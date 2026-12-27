import type { Logger } from 'pino';
import type { StorageService } from '../../lib/storage.js';
import { RefreshToken } from '../auth/refreshToken.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Message } from '../messages/message.model.js';
import { ScheduledMessage } from '../messages/scheduledMessage.model.js';
import { UploadBlob } from '../uploads/uploadBlob.model.js';
import { User } from '../users/user.model.js';

export interface CleanupResult {
  usersDeleted: number;
  conversationsDeleted: number;
  messagesDeleted: number;
  filesDeleted: number;
}

export interface ScheduleCleanupOptions {
  intervalMs?: number;
  logger?: Logger;
  storage?: StorageService;
}

export async function runCleanup(
  now: Date = new Date(),
  storage?: StorageService,
): Promise<CleanupResult> {
  const [expiredUsers, expiredRooms] = await Promise.all([
    User.find({ isDemo: true, expiresAt: { $lte: now } }, { _id: 1, avatarKey: 1, isBot: 1 }).lean(),
    Conversation.find(
      { isEphemeralRoom: true, expiresAt: { $lte: now } },
      { _id: 1, avatarKey: 1 },
    ).lean(),
  ]);

  if (expiredUsers.length === 0 && expiredRooms.length === 0) {
    return { usersDeleted: 0, conversationsDeleted: 0, messagesDeleted: 0, filesDeleted: 0 };
  }

  const expiredUserIds = expiredUsers.map((u) => u._id);
  const expiredUserHexSet = new Set(expiredUserIds.map((id) => id.toString()));

  // Only delete non-room conversations if EVERY member belongs to expiredUsers
  // (never wipe an active room or conversation that contains unexpired/real users).
  const candidateConvs =
    expiredUserIds.length > 0
      ? await Conversation.find(
          { isEphemeralRoom: { $ne: true }, 'members.userId': { $in: expiredUserIds } },
          { _id: 1, avatarKey: 1, members: 1 },
        ).lean()
      : [];
  const expiredDemoConvs = candidateConvs.filter((c) =>
    c.members.every((m) => expiredUserHexSet.has(m.userId.toString())),
  );

  const convIdMap = new Map<
    string,
    { _id: (typeof expiredRooms)[number]['_id']; avatarKey?: string }
  >();
  for (const c of [...expiredRooms, ...expiredDemoConvs]) {
    convIdMap.set(c._id.toString(), c);
  }
  const convIds = Array.from(convIdMap.values()).map((c) => c._id);

  const storageKeys: string[] = [];
  for (const u of expiredUsers) {
    if (u.avatarKey) storageKeys.push(u.avatarKey);
  }
  for (const c of convIdMap.values()) {
    if (c.avatarKey) storageKeys.push(c.avatarKey);
  }

  if (convIds.length > 0) {
    const msgsWithMedia = await Message.find(
      { conversationId: { $in: convIds }, 'attachment.key': { $exists: true } },
      { 'attachment.key': 1 },
    ).lean();
    for (const m of msgsWithMedia) {
      if (m.attachment?.key) storageKeys.push(m.attachment.key);
    }
  }

  if (storage && storageKeys.length > 0) {
    await storage.deleteKeys(storageKeys).catch(() => undefined);
  }

  const orphanBlobRes =
    expiredUserHexSet.size > 0
      ? await UploadBlob.deleteMany({
          ownerId: { $in: Array.from(expiredUserHexSet).map((s) => s.toLowerCase()) },
        })
      : { deletedCount: 0 };

  const msgResult =
    convIds.length > 0
      ? await Message.deleteMany({ conversationId: { $in: convIds } })
      : { deletedCount: 0 };

  if (convIds.length > 0) {
    await ScheduledMessage.deleteMany({ conversationId: { $in: convIds } });
  }

  const convResult =
    convIds.length > 0
      ? await Conversation.deleteMany({ _id: { $in: convIds } })
      : { deletedCount: 0 };

  if (expiredUserIds.length > 0) {
    await RefreshToken.deleteMany({ userId: { $in: expiredUserIds } });
  }

  const userResult =
    expiredUserIds.length > 0
      ? await User.deleteMany({ _id: { $in: expiredUserIds }, isDemo: true })
      : { deletedCount: 0 };

  return {
    usersDeleted: userResult.deletedCount ?? 0,
    conversationsDeleted: convResult.deletedCount ?? 0,
    messagesDeleted: msgResult.deletedCount ?? 0,
    filesDeleted: storageKeys.length + (orphanBlobRes.deletedCount ?? 0),
  };
}

export function scheduleCleanup({
  intervalMs = 60 * 60 * 1000,
  logger,
  storage,
}: ScheduleCleanupOptions = {}): () => void {
  const timer = setInterval(() => {
    void runCleanup(new Date(), storage)
      .then((result) => {
        if (
          result.usersDeleted > 0 ||
          result.conversationsDeleted > 0 ||
          result.messagesDeleted > 0
        ) {
          logger?.info(result, 'Demo/room cleanup completed');
        }
      })
      .catch((err: unknown) => {
        logger?.error({ err }, 'Demo/room cleanup failed');
      });
  }, intervalMs);

  timer.unref?.();

  return () => {
    clearInterval(timer);
  };
}
