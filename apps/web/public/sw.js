self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = { title: 'Relay', body: 'New notification', url: '/chat', tag: 'relay' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data.text();
  }
  const rawUrl = typeof data.url === 'string' ? data.url : '/chat';
  const safeUrl = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/chat';
  const isCall = typeof data.tag === 'string' && data.tag.startsWith('call-');
  const options = {
    body: data.body,
    icon: '/icon-192.png?v=2',
    badge: '/icon-192.png?v=2',
    tag: data.tag,
    data: { url: safeUrl },
    ...(isCall
      ? {
          requireInteraction: true,
          renotify: true,
          vibrate: [300, 150, 300, 150, 300],
          actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'dismiss', title: 'Dismiss' },
          ],
        }
      : {}),
  };
  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const rawUrl = event.notification.data?.url;
  const targetUrl =
    typeof rawUrl === 'string' && rawUrl.startsWith('/') && !rawUrl.startsWith('//')
      ? rawUrl
      : '/chat';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.url.includes(self.location.origin)) {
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
