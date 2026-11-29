// ==========================================================================
// MYENGLISHLIB - SERVICE WORKER
// Chỉ để trình duyệt cho cài ứng dụng và hiện thông báo hệ thống. CỐ Ý KHÔNG có
// sự kiện fetch và không cache gì: mọi request đi thẳng ra mạng như khi chưa có
// service worker, nên header `Cache-Control: no-cache` (ADR 0003) vẫn quyết định
// độ mới. Lý do: docs/adr/0009-pwa-install-without-offline.md.
// ==========================================================================

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Bấm thông báo: đưa tab đang mở đúng trang lên trước; không có thì mở trang đó.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || 'index.html', self.registration.scope).href;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = tabs.find(c => c.url === target);
    if (same) return same.focus();
    return self.clients.openWindow(target);
  })());
});
