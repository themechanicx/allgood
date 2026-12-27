import type { Logger } from 'pino';
import { RefreshToken } from '../auth/refreshToken.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Message } from '../messages/message.model.js';
import { User } from '../users/user.model.js';

export interface CleanupResult {
  usersDeleted: number;
  conversationsDeleted: number;
  messagesDeleted: number;
}

export interface ScheduleCleanupOptions {
  intervalMs?: number;
  logger?: Logger;
}

export async function runCleanup(now: Date = new Date()): Promise<CleanupResult> {
  const expiredUsers = await User.find({ isDemo: true, expiresAt: { $lte: now } }, { _id: 1 }).lean();
  if (expiredUsers.length === 0) {
    return { usersDeleted: 0, conversationsDeleted: 0, messagesDeleted: 0 };
  }

  const expiredIds = expiredUsers.map((u) => u._id);
  const convDocs = await Conversation.find({ 'members.userId': { $in: expiredIds } }, { _id: 1 }).lean();
  const convIds = convDocs.map((c) => c._id);

  const msgResult =
    convIds.length > 0
      ? await Message.deleteMany({ conversationId: { $in: convIds } })
      : { deletedCount: 0 };

  const convResult =
    convIds.length > 0
      ? await Conversation.deleteMany({ _id: { $in: convIds } })
      : { deletedCount: 0 };

  await RefreshToken.deleteMany({ userId: { $in: expiredIds } });

  const userResult = await User.deleteMany({ _id: { $in: expiredIds }, isDemo: true });

  return {
    usersDeleted: userResult.deletedCount ?? 0,
    conversationsDeleted: convResult.deletedCount ?? 0,
    messagesDeleted: msgResult.deletedCount ?? 0,
  };
}

export function scheduleCleanup({
  intervalMs = 60 * 60 * 1000,
  logger,
}: ScheduleCleanupOptions = {}): () => void {
  const timer = setInterval(() => {
    void runCleanup()
      .then((result) => {
        if (
          result.usersDeleted > 0 ||
          result.conversationsDeleted > 0 ||
          result.messagesDeleted > 0
        ) {
          logger?.info(result, 'Demo cleanup completed');
        }
      })
      .catch((err: unknown) => {
        logger?.error({ err }, 'Demo cleanup failed');
      });
  }, intervalMs);

  timer.unref?.();

  return () => {
    clearInterval(timer);
  };
}
