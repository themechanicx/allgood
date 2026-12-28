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

export interface PushTestResult {
  enabled: boolean;
  subscriptionCount: number;
  sent: number;
  failed: number;
  lastError: string | null;
}

export interface PushService {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  saveSubscription(userId: string, sub: PushSubscriptionInput): Promise<void>;
  removeSubscription(userId: string, endpoint: string): Promise<void>;
  getSubscriptionCount(userId: string): Promise<number>;
  sendTestPush(userId: string): Promise<PushTestResult>;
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

  async function getSubscriptionCount(userId: string): Promise<number> {
    const user = await User.findById(userId, { pushSubscriptions: 1 }).lean();
    return user?.pushSubscriptions?.length ?? 0;
  }

  async function sendPayloadToUser(
    userId: string,
    payload: PushPayload,
  ): Promise<PushTestResult> {
    const user = await User.findById(userId, { pushSubscriptions: 1 }).lean();
    const subs = user?.pushSubscriptions ?? [];
    if (!enabled) {
      return {
        enabled: false,
        subscriptionCount: subs.length,
        sent: 0,
        failed: 0,
        lastError: null,
      };
    }
    if (subs.length === 0) {
      return {
        enabled: true,
        subscriptionCount: 0,
        sent: 0,
        failed: 0,
        lastError: 'No registered push subscriptions for this account.',
      };
    }

    const jsonPayload = JSON.stringify(payload);
    const deadEndpoints: string[] = [];
    let sent = 0;
    let failed = 0;
    let lastError: string | null = null;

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
          sent += 1;
        } catch (err: unknown) {
          failed += 1;
          const status =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          const errBody =
            typeof err === 'object' && err !== null && 'body' in err
              ? String((err as { body?: unknown }).body ?? '').slice(0, 160)
              : '';
          const errMsg = err instanceof Error ? err.message : String(err);
          lastError = status ? `HTTP ${status}${errBody ? `: ${errBody}` : ''}` : errMsg;
          if (status === 404 || status === 410) {
            deadEndpoints.push(sub.endpoint);
          } else {
            config.logger?.warn({ err, userId, status }, 'Web Push send failed');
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

    return {
      enabled: true,
      subscriptionCount: Math.max(0, subs.length - deadEndpoints.length),
      sent,
      failed,
      lastError,
    };
  }

  async function notifyUser(userId: string, payload: PushPayload): Promise<void> {
    if (!enabled) return;
    await sendPayloadToUser(userId, payload);
  }

  async function sendTestPush(userId: string): Promise<PushTestResult> {
    return sendPayloadToUser(userId, {
      title: 'Relay Test Alert',
      body: 'Closed-app call & message alerts are active on this device.',
      url: '/chat',
      tag: 'relay-test',
      urgency: 'high',
      ttl: 60,
    });
  }

  return {
    enabled,
    publicKey: enabled ? (config.publicKey ?? null) : null,
    saveSubscription,
    removeSubscription,
    getSubscriptionCount,
    sendTestPush,
    notifyUser,
  };
}
