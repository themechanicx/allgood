const SHARE_CACHE_NAME = 'relay-share-target-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'POST') return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin || url.pathname !== '/share-target') return;

  event.respondWith(
    (async () => {
      try {
        const formData = await req.formData();
        const title = String(formData.get('title') || '');
        const text = String(formData.get('text') || '');
        const sharedUrl = String(formData.get('url') || '');
        const rawFiles = formData.getAll('media');

        const cache = await caches.open(SHARE_CACHE_NAME);
        const existingKeys = await cache.keys();
        await Promise.all(existingKeys.map((k) => cache.delete(k)));

        const filesMeta = [];
        for (let i = 0; i < rawFiles.length && i < 5; i += 1) {
          const entry = rawFiles[i];
          if (entry && typeof entry === 'object' && 'arrayBuffer' in entry) {
            const cacheKey = `/__share_file_${Date.now()}_${i}`;
            const fileName = entry.name || `shared-file-${i + 1}`;
            const fileType = entry.type || 'application/octet-stream';
            await cache.put(
              cacheKey,
              new Response(entry, {
                headers: { 'Content-Type': fileType },
              }),
            );
            filesMeta.push({ cacheKey, name: fileName, type: fileType });
          }
        }

        await cache.put(
          '/__share_meta',
          new Response(
            JSON.stringify({
              title,
              text,
              url: sharedUrl,
              files: filesMeta,
              ts: Date.now(),
            }),
            { headers: { 'Content-Type': 'application/json' } },
          ),
        );
      } catch {
        // Redirect to chat even if parsing fails.
      }
      return Response.redirect('/chat?share=1', 303);
    })(),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = {
    title: 'allgood?',
    body: 'New notification',
    url: '/chat',
    tag: 'allgood',
    callId: '',
    kind: '',
    userId: '',
    rejectToken: '',
  };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data.text();
  }
  const rawUrl = typeof data.url === 'string' ? data.url : '/chat';
  const safeUrl = rawUrl.startsWith('/') && !/^\/[/\\]/.test(rawUrl) ? rawUrl : '/chat';
  const isCall = typeof data.tag === 'string' && data.tag.startsWith('call-') && Boolean(data.callId);
  const isMessage = typeof data.tag === 'string' && data.tag.startsWith('conv-');
  const answerUrl = isCall
    ? `${safeUrl}${safeUrl.includes('?') ? '&' : '?'}autoAnswer=1`
    : safeUrl;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const targetPathname = (() => {
        try {
          return new URL(safeUrl, self.location.origin).pathname;
        } catch {
          return '';
        }
      })();

      // Skip duplicate OS call banner when an allgood? window is already visible & focused in foreground.
      if (isCall) {
        const hasFocusedVisible = clientList.some((c) => {
          try {
            return (
              new URL(c.url).origin === self.location.origin &&
              c.focused &&
              c.visibilityState === 'visible'
            );
          } catch {
            return false;
          }
        });
        if (hasFocusedVisible) return undefined;
      }

      // Skip duplicate message banner only when user is actively viewing that exact conversation.
      if (isMessage && targetPathname) {
        const viewingConversation = clientList.some((c) => {
          try {
            const clientUrl = new URL(c.url);
            return (
              clientUrl.origin === self.location.origin &&
              clientUrl.pathname === targetPathname &&
              c.focused &&
              c.visibilityState === 'visible'
            );
          } catch {
            return false;
          }
        });
        if (viewingConversation) return undefined;
      }

      const options = {
        body: data.body,
        icon: '/icon-192.png?v=3',
        badge: '/icon-192.png?v=3',
        tag: data.tag,
        data: {
          url: safeUrl,
          answerUrl,
          callId: isCall ? String(data.callId) : '',
          userId: isCall && typeof data.userId === 'string' ? data.userId : '',
          rejectToken: isCall && typeof data.rejectToken === 'string' ? data.rejectToken : '',
        },
        ...(isCall
          ? {
              requireInteraction: true,
              renotify: true,
              vibrate: [400, 200, 400, 200, 400, 200, 400],
              actions: [
                { action: 'answer', title: 'Answer' },
                { action: 'dismiss', title: 'Decline' },
              ],
            }
          : {
              renotify: true,
              vibrate: [180, 80, 180],
            }),
      };
      return self.registration.showNotification(data.title, options);
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const payload = event.notification.data || {};
  const callId = typeof payload.callId === 'string' ? payload.callId : '';

  if (event.action === 'dismiss') {
    if (callId && payload.userId && payload.rejectToken) {
      event.waitUntil(
        fetch(`/api/calls/${encodeURIComponent(callId)}/reject-push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: payload.userId,
            rejectToken: payload.rejectToken,
          }),
        }).catch(() => undefined),
      );
    }
    return;
  }

  const chosen =
    event.action === 'answer' && typeof payload.answerUrl === 'string'
      ? payload.answerUrl
      : payload.url;
  const targetUrl =
    typeof chosen === 'string' && chosen.startsWith('/') && !/^\/[/\\]/.test(chosen)
      ? chosen
      : '/chat';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        let sameOrigin = false;
        try {
          sameOrigin = new URL(client.url).origin === self.location.origin;
        } catch {
          sameOrigin = false;
        }
        if ('focus' in client && sameOrigin) {
          // Focus first and postMessage so already-open SPAs route without dropping WebSocket/call state.
          return client.focus().then(() => {
            client.postMessage({ type: 'RELAY_NAVIGATE', url: targetUrl });
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
