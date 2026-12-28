import type { PushSubscriptionInput } from '@chat/shared';
import type { Logger } from 'pino';
import * as webpush from 'web-push';
import { User } from '../users/user.model.js';
import { createFcmClient } from './fcm.js';

export interface PushConfig {
  publicKey?: string;
  privateKey?: string;
  subject?: string;
  firebaseServiceAccountJson?: string;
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
  callerName?: string;
  conversationId?: string;
  kind?: 'audio' | 'video';
  type?: 'call_invite' | 'call_ended' | 'message' | 'test';
  rejectToken?: string;
  userId?: string;
}

export interface PushTestResult {
  enabled: boolean;
  fcmEnabled: boolean;
  subscriptionCount: number;
  fcmTokenCount: number;
  sent: number;
  fcmSent: number;
  failed: number;
  lastError: string | null;
}

export interface PushService {
  readonly enabled: boolean;
  readonly fcmEnabled: boolean;
  readonly publicKey: string | null;
  saveSubscription(userId: string, sub: PushSubscriptionInput): Promise<void>;
  removeSubscription(userId: string, endpoint: string): Promise<void>;
  saveFcmToken(userId: string, token: string, platform: 'android' | 'ios'): Promise<void>;
  removeFcmToken(userId: string, token: string): Promise<void>;
  getSubscriptionCount(userId: string): Promise<number>;
  getFcmTokenCount(userId: string): Promise<number>;
  sendTestPush(userId: string): Promise<PushTestResult>;
  notifyUser(userId: string, payload: PushPayload): Promise<void>;
}

const MAX_SUBSCRIPTIONS_PER_USER = 10;
const MAX_FCM_TOKENS_PER_USER = 10;

export function createPushService(config: PushConfig): PushService {
  let webEnabled = Boolean(config.publicKey && config.privateKey && config.subject);

  if (webEnabled) {
    try {
      webpush.setVapidDetails(config.subject!, config.publicKey!, config.privateKey!);
    } catch (err) {
      webEnabled = false;
      config.logger?.error({ err }, 'Invalid VAPID configuration; Web Push disabled');
    }
  }

  const fcm = createFcmClient(config.firebaseServiceAccountJson, config.logger);
  const anyEnabled = webEnabled || fcm.enabled;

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

  async function saveFcmToken(
    userId: string,
    token: string,
    platform: 'android' | 'ios',
  ): Promise<void> {
    const entry = { token, platform, updatedAt: new Date() };
    await User.updateOne(
      { _id: userId },
      { $pull: { fcmTokens: { token } } },
    ).exec();
    await User.updateOne(
      { _id: userId },
      {
        $push: {
          fcmTokens: {
            $each: [entry],
            $slice: -MAX_FCM_TOKENS_PER_USER,
          },
        },
      },
    ).exec();
  }

  async function removeFcmToken(userId: string, token: string): Promise<void> {
    await User.updateOne(
      { _id: userId },
      { $pull: { fcmTokens: { token } } },
    ).exec();
  }

  async function getSubscriptionCount(userId: string): Promise<number> {
    const user = await User.findById(userId, { pushSubscriptions: 1 }).lean();
    return user?.pushSubscriptions?.length ?? 0;
  }

  async function getFcmTokenCount(userId: string): Promise<number> {
    const user = await User.findById(userId, { fcmTokens: 1 }).lean();
    return user?.fcmTokens?.length ?? 0;
  }

  function toFcmData(payload: PushPayload): Record<string, string> {
    const inferredType =
      payload.type ??
      (payload.callId && payload.rejectToken
        ? 'call_invite'
        : payload.tag?.startsWith('call-')
          ? 'call_ended'
          : 'message');
    return {
      type: inferredType,
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.tag ?? 'relay',
      callId: payload.callId ?? '',
      callerName: payload.callerName ?? '',
      conversationId: payload.conversationId ?? '',
      kind: payload.kind ?? '',
      rejectToken: payload.rejectToken ?? '',
      userId: payload.userId ?? '',
    };
  }

  async function sendPayloadToUser(
    userId: string,
    payload: PushPayload,
  ): Promise<PushTestResult> {
    const user = await User.findById(userId, { pushSubscriptions: 1, fcmTokens: 1 }).lean();
    const subs = user?.pushSubscriptions ?? [];
    const tokens = (user?.fcmTokens ?? []).map((t) => t.token);

    if (!anyEnabled) {
      return {
        enabled: false,
        fcmEnabled: false,
        subscriptionCount: subs.length,
        fcmTokenCount: tokens.length,
        sent: 0,
        fcmSent: 0,
        failed: 0,
        lastError: null,
      };
    }

    const deadEndpoints: string[] = [];
    let sent = 0;
    let fcmSent = 0;
    let failed = 0;
    let deadFcmCount = 0;
    let lastError: string | null = null;

    const webTask = (async () => {
      if (!webEnabled || subs.length === 0) return;
      const jsonPayload = JSON.stringify(payload);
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
    })();

    const fcmTask = (async () => {
      if (!fcm.enabled || tokens.length === 0) return;
      const res = await fcm.sendDataToTokens(tokens, toFcmData(payload), {
        priority: payload.urgency === 'normal' ? 'NORMAL' : 'HIGH',
        ttlSeconds: payload.ttl ?? 60,
      });
      fcmSent += res.sent;
      failed += res.failed;
      if (res.lastError && !lastError) lastError = res.lastError;
      if (res.deadTokens.length > 0) {
        deadFcmCount = res.deadTokens.length;
        await User.updateOne(
          { _id: userId },
          { $pull: { fcmTokens: { token: { $in: res.deadTokens } } } },
        ).exec();
      }
    })();

    await Promise.all([webTask, fcmTask]);

    const remainingFcm = Math.max(0, tokens.length - deadFcmCount);
    return {
      enabled: webEnabled,
      fcmEnabled: fcm.enabled,
      subscriptionCount: Math.max(0, subs.length - deadEndpoints.length),
      fcmTokenCount: remainingFcm,
      sent,
      fcmSent,
      failed,
      lastError:
        sent + fcmSent === 0 && subs.length + tokens.length === 0
          ? 'No registered push subscriptions for this account.'
          : lastError,
    };
  }

  async function notifyUser(userId: string, payload: PushPayload): Promise<void> {
    if (!anyEnabled) return;
    await sendPayloadToUser(userId, payload);
  }

  async function sendTestPush(userId: string): Promise<PushTestResult> {
    return sendPayloadToUser(userId, {
      type: 'test',
      title: 'Relay Test Alert',
      body: 'Closed-app call & message alerts are active on this device.',
      url: '/chat',
      tag: 'relay-test',
      urgency: 'high',
      ttl: 60,
    });
  }

  return {
    enabled: anyEnabled,
    fcmEnabled: fcm.enabled,
    publicKey: webEnabled ? (config.publicKey ?? null) : null,
    saveSubscription,
    removeSubscription,
    saveFcmToken,
    removeFcmToken,
    getSubscriptionCount,
    getFcmTokenCount,
    sendTestPush,
    notifyUser,
  };
}
