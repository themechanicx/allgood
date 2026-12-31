'use client';

import { apiFetch } from './api';

export type PushStatus = 'enabled' | 'disabled' | 'denied' | 'unsupported' | 'unconfigured';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export async function getPushState(): Promise<PushStatus> {
  if (typeof window !== 'undefined' && window.RelayNative?.isNativeApp?.()) {
    return 'enabled';
  }
  if (
    typeof window === 'undefined' ||
    typeof Notification === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';

  try {
    const cfg = await apiFetch<{ enabled: boolean; publicKey: string | null }>(
      '/api/push/vapid-public-key',
      { skipAuthRefresh: true },
    );
    if (!cfg.enabled || !cfg.publicKey) return 'unconfigured';

    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return sub ? 'enabled' : 'disabled';
  } catch {
    return 'unconfigured';
  }
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export interface ServerPushStatus {
  enabled: boolean;
  fcmEnabled?: boolean;
  subscriptionCount: number;
  fcmTokenCount?: number;
}

export interface PushTestResult {
  enabled: boolean;
  fcmEnabled?: boolean;
  subscriptionCount: number;
  fcmTokenCount?: number;
  sent: number;
  fcmSent?: number;
  nativeSent?: number;
  failed: number;
  lastError: string | null;
}

export async function getServerPushStatus(): Promise<ServerPushStatus | null> {
  try {
    return await apiFetch<ServerPushStatus>('/api/push/status');
  } catch {
    return null;
  }
}

export async function sendTestPush(): Promise<PushTestResult> {
  return apiFetch<PushTestResult>('/api/push/test', { method: 'POST' });
}

export async function syncNativeFcmToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const token = window.RelayNative?.getFcmToken?.();
    if (!token || token.length < 16) return false;
    await apiFetch('/api/push/fcm-token', {
      method: 'POST',
      body: JSON.stringify({ token, platform: 'android' }),
    });
    return true;
  } catch {
    return false;
  }
}

export async function syncNativeBackgroundStream(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.RelayNative?.startBackgroundConnection) {
    return false;
  }
  try {
    const res = await apiFetch<{ streamToken: string }>('/api/push/native-stream-token', {
      method: 'POST',
    });
    if (!res.streamToken) return false;
    window.RelayNative.startBackgroundConnection(res.streamToken);
    return true;
  } catch {
    return false;
  }
}

export function stopNativeBackgroundStream(): void {
  if (typeof window === 'undefined') return;
  try {
    window.RelayNative?.stopBackgroundConnection?.();
  } catch {
    // Ignore native bridge errors outside the APK.
  }
}

export async function subscribeWebPush(): Promise<PushStatus> {
  if (typeof window !== 'undefined' && window.RelayNative?.isNativeApp?.()) {
    return 'enabled';
  }
  if (
    typeof window === 'undefined' ||
    typeof Notification === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported';
  }
  const cfg = await apiFetch<{ enabled: boolean; publicKey: string | null }>(
    '/api/push/vapid-public-key',
    { skipAuthRefresh: true },
  );
  if (!cfg.enabled || !cfg.publicKey) return 'unconfigured';

  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'disabled';

  const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  void reg.update().catch(() => undefined);
  await navigator.serviceWorker.ready;
  const targetKey = urlBase64ToUint8Array(cfg.publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub?.options?.applicationServerKey) {
    const existingKey = new Uint8Array(sub.options.applicationServerKey);
    if (!uint8ArraysEqual(existingKey, targetKey)) {
      await sub.unsubscribe().catch(() => undefined);
      sub = null;
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: targetKey as unknown as BufferSource,
    });
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Browser returned an incomplete push subscription');
  }

  await apiFetch('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
    }),
  });
  return 'enabled';
}

export async function unsubscribeWebPush(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => undefined);
  await apiFetch('/api/push/subscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint }),
  }).catch(() => undefined);
}

/**
 * Re-registers the existing browser PushSubscription with the server whenever
 * Notifications are already granted so rotated endpoints/keys never silently drop calls.
 */
export async function syncPushSubscriptionIfGranted(): Promise<PushStatus> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    typeof Notification === 'undefined'
  ) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'disabled';

  try {
    const cfg = await apiFetch<{ enabled: boolean; publicKey: string | null }>(
      '/api/push/vapid-public-key',
      { skipAuthRefresh: true },
    );
    if (!cfg.enabled || !cfg.publicKey) return 'unconfigured';

    const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    void reg.update().catch(() => undefined);
    await navigator.serviceWorker.ready;
    const targetKey = urlBase64ToUint8Array(cfg.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub?.options?.applicationServerKey) {
      const existingKey = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKey, targetKey)) {
        await sub.unsubscribe().catch(() => undefined);
        sub = null;
      }
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: targetKey as unknown as BufferSource,
      });
    }
    const json = sub.toJSON();
    if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
      await apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
        }),
      });
      return 'enabled';
    }
    return 'disabled';
  } catch {
    return 'disabled';
  }
}
