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

export interface RedisPresenceService extends PresenceService {
  disconnectWithTimestamp(userId: string): Promise<PresenceDisconnectResult>;
}

export function createPresenceService(redis: Redis): RedisPresenceService {
  async function connect(userId: string): Promise<boolean> {
    const count = await redis.hincrby(PRESENCE_COUNTS_KEY, userId, 1);
    return count === 1;
  }

  async function disconnectWithTimestamp(userId: string): Promise<PresenceDisconnectResult> {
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
    isOnline,
  };
}
