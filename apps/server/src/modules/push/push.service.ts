import type { PushSubscriptionInput } from '@chat/shared';
import type { Logger } from 'pino';
import * as webpush from 'web-push';
import { User } from '../users/user.model.js';

export interface PushConfig {
  publicKey?: string;
  privateKey?: string;
  subject?: string;
  logger?: Logger;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  ttl?: number;
  callId?: string;
  kind?: 'audio' | 'video';
  rejectToken?: string;
  userId?: string;
}

export interface PushService {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  saveSubscription(userId: string, sub: PushSubscriptionInput): Promise<void>;
  removeSubscription(userId: string, endpoint: string): Promise<void>;
  notifyUser(userId: string, payload: PushPayload): Promise<void>;
}

const MAX_SUBSCRIPTIONS_PER_USER = 10;

export function createPushService(config: PushConfig): PushService {
  let enabled = Boolean(config.publicKey && config.privateKey && config.subject);

  if (enabled) {
    try {
      webpush.setVapidDetails(config.subject!, config.publicKey!, config.privateKey!);
    } catch (err) {
      enabled = false;
      config.logger?.error({ err }, 'Invalid VAPID configuration; Web Push disabled');
    }
  }

  async function saveSubscription(userId: string, sub: PushSubscriptionInput): Promise<void> {
    const entry = {
      endpoint: sub.endpoint,
      keys: sub.keys,
      createdAt: new Date(),
    };
    await User.updateOne(
      { _id: userId },
      { $pull: { pushSubscriptions: { endpoint: sub.endpoint } } },
    ).exec();
    await User.updateOne(
      { _id: userId },
      {
        $push: {
          pushSubscriptions: {
            $each: [entry],
            $slice: -MAX_SUBSCRIPTIONS_PER_USER,
          },
        },
      },
    ).exec();
  }

  async function removeSubscription(userId: string, endpoint: string): Promise<void> {
    await User.updateOne(
      { _id: userId },
      { $pull: { pushSubscriptions: { endpoint } } },
    ).exec();
  }

  async function notifyUser(userId: string, payload: PushPayload): Promise<void> {
    if (!enabled) return;
    const user = await User.findById(userId, { pushSubscriptions: 1 }).lean();
    const subs = user?.pushSubscriptions ?? [];
    if (subs.length === 0) return;

    const jsonPayload = JSON.stringify(payload);
    const deadEndpoints: string[] = [];

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            jsonPayload,
            {
              TTL: payload.ttl ?? 60,
              urgency: payload.urgency ?? 'normal',
            },
          );
        } catch (err: unknown) {
          const status =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (status === 404 || status === 410) {
            deadEndpoints.push(sub.endpoint);
          } else {
            config.logger?.warn({ err, userId }, 'Web Push send failed');
          }
        }
      }),
    );

    if (deadEndpoints.length > 0) {
      await User.updateOne(
        { _id: userId },
        { $pull: { pushSubscriptions: { endpoint: { $in: deadEndpoints } } } },
      ).exec();
    }
  }

  return {
    enabled,
    publicKey: enabled ? (config.publicKey ?? null) : null,
    saveSubscription,
    removeSubscription,
    notifyUser,
  };
}
