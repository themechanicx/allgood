import type { Redis } from 'ioredis';
import { User } from '../modules/users/user.model.js';
import type { PresenceDisconnectResult, PresenceService } from './types.js';

export const PRESENCE_COUNTS_KEY = 'presence:counts';

// Atomically decrements a user's socket count and deletes the hash field at <= 0.
// Returns:
//   -1 when the user was already offline (missing or <= 0)
//    0 when this disconnect transitioned the user from online -> offline
//   >0 when the user still has active sockets remaining
const SAFE_DECREMENT_SCRIPT = `
local cur = tonumber(redis.call('HGET', KEYS[1], ARGV[1]))
if not cur or cur <= 0 then
  if cur then
    redis.call('HDEL', KEYS[1], ARGV[1])
  end
  return -1
end
local nextVal = redis.call('HINCRBY', KEYS[1], ARGV[1], -1)
if nextVal <= 0 then
  redis.call('HDEL', KEYS[1], ARGV[1])
  return 0
end
return nextVal
`;

// Atomically subtracts N sockets for a user and deletes the hash field at <= 0.
// Returns:
//   -1 when the user was already offline (missing or <= 0)
//    0 when this subtraction transitioned the user from online -> offline
//   >0 when the user still has active sockets remaining
const SAFE_SUBTRACT_SCRIPT = `
local cur = tonumber(redis.call('HGET', KEYS[1], ARGV[1]))
local delta = tonumber(ARGV[2]) or 1
if not cur or cur <= 0 then
  if cur then
    redis.call('HDEL', KEYS[1], ARGV[1])
  end
  return -1
end
local nextVal = redis.call('HINCRBY', KEYS[1], ARGV[1], -delta)
if nextVal <= 0 then
  redis.call('HDEL', KEYS[1], ARGV[1])
  return 0
end
return nextVal
`;

export interface RedisPresenceService extends PresenceService {
  disconnectWithTimestamp(userId: string): Promise<PresenceDisconnectResult>;
  cleanupInstance(): Promise<void>;
}

export function createPresenceService(redis: Redis): RedisPresenceService {
  const localCounts = new Map<string, number>();

  async function connect(userId: string): Promise<boolean> {
    localCounts.set(userId, (localCounts.get(userId) ?? 0) + 1);
    const count = await redis.hincrby(PRESENCE_COUNTS_KEY, userId, 1);
    return count === 1;
  }

  async function disconnectWithTimestamp(userId: string): Promise<PresenceDisconnectResult> {
    const localCur = localCounts.get(userId) ?? 0;
    if (localCur <= 1) {
      localCounts.delete(userId);
    } else {
      localCounts.set(userId, localCur - 1);
    }

    const result = Number(await redis.eval(SAFE_DECREMENT_SCRIPT, 1, PRESENCE_COUNTS_KEY, userId));
    if (result !== 0) {
      return { wentOffline: false, lastSeen: null };
    }

    const lastSeen = new Date();
    await User.updateOne({ _id: userId }, { $set: { lastSeen } }).exec();
    return { wentOffline: true, lastSeen };
  }

  async function disconnect(userId: string): Promise<boolean> {
    const { wentOffline } = await disconnectWithTimestamp(userId);
    return wentOffline;
  }

  async function cleanupInstance(): Promise<void> {
    const entries = Array.from(localCounts.entries());
    localCounts.clear();
    if (entries.length === 0) return;

    const wentOfflineIds: string[] = [];
    await Promise.allSettled(
      entries.map(async ([userId, count]) => {
        if (count <= 0) return;
        const remaining = Number(
          await redis.eval(SAFE_SUBTRACT_SCRIPT, 1, PRESENCE_COUNTS_KEY, userId, String(count)),
        );
        if (remaining === 0) {
          wentOfflineIds.push(userId);
        }
      }),
    );

    if (wentOfflineIds.length > 0) {
      await User.updateMany(
        { _id: { $in: wentOfflineIds } },
        { $set: { lastSeen: new Date() } },
      ).exec();
    }
  }

  async function isOnline(userIds: string[]): Promise<Record<string, boolean>> {
    if (userIds.length === 0) {
      return {};
    }

    const values = await redis.hmget(PRESENCE_COUNTS_KEY, ...userIds);
    const result: Record<string, boolean> = {};
    for (let i = 0; i < userIds.length; i += 1) {
      result[userIds[i]!] = Number(values[i]) > 0;
    }
    return result;
  }

  return {
    connect,
    disconnect,
    disconnectWithTimestamp,
    cleanupInstance,
    isOnline,
  };
}
