self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = {
    title: 'Relay',
    body: 'New notification',
    url: '/chat',
    tag: 'relay',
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

      // Skip duplicate OS call banner when a Relay window is already visible & focused in foreground.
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
        icon: '/icon-192.png?v=2',
        badge: '/icon-192.png?v=2',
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
          return Promise.resolve(client.navigate(targetUrl))
            .catch(() => undefined)
            .then(() => client.focus());
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
