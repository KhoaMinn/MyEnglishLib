// ==========================================================================
// MYENGLISHLIB - SERVICE WORKER
// Cài ứng dụng, thông báo hệ thống và dùng offline (ADR 0010, thay phần cache của ADR 0009).
//
// - File của site: MẠNG TRƯỚC. Có mạng thì luôn lấy bản mới như chưa có service worker
//   (header `no-cache`, ADR 0003, vẫn quyết định độ mới) và cất bản đó vào cache; mất mạng
//   hoặc mạng treo quá NETWORK_TIMEOUT_MS thì trả bản đã cất. Không có tên cache theo phiên bản.
// - Tải sẵn: offline-files.json (scripts/offline-manifest.mjs, dựng lúc deploy) liệt kê mọi
//   file kèm mã băm; khi cài và mỗi lần mở trang (cách nhau TOPUP_EVERY_MS) chỉ tải lại file
//   đổi mã băm, bỏ file đã xoá, để bản offline luôn đồng bộ một phiên bản.
// - Firebase SDK (URL có số phiên bản) và font: CACHE TRƯỚC. Firestore, đăng nhập: đi thẳng.
// ==========================================================================

const CACHE = 'myenglishlib-offline';
const META_PATH = '__offline-meta__';
const MANIFEST_PATH = 'offline-files.json';
const NETWORK_TIMEOUT_MS = 4000;
const TOPUP_EVERY_MS = 10 * 60 * 1000;
const PARALLEL = 6;

/** Cách xử lý một request GET: 'site' | 'immutable' | 'font-css' | null (đi thẳng ra mạng). */
function offlineRoute(url, scope) {
  const u = new URL(url);
  const s = new URL(scope);
  if (u.origin === s.origin) {
    if (!u.pathname.startsWith(s.pathname)) return null;
    const path = u.pathname.slice(s.pathname.length);
    if (path === 'sw.js' || path === MANIFEST_PATH || path === META_PATH) return null;
    return 'site';
  }
  if (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/')) return 'immutable';
  if (u.hostname === 'fonts.gstatic.com') return 'immutable';
  if (u.hostname === 'fonts.googleapis.com') return 'font-css';
  return null;
}

/** Khoá cache của file site: bỏ query/hash (test.html?type=quiz → test.html), '/' → index.html. */
function siteKey(url) {
  const u = new URL(url);
  let path = u.pathname;
  if (path.endsWith('/')) path += 'index.html';
  return u.origin + path;
}

/** Link font trong CSS của Google Fonts (CSS trả theo trình duyệt đang hỏi). */
function fontFileUrls(css) {
  return [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+)\)/g)].map((m) => m[1]);
}

/** File cần tải lại: chưa có trong cache hoặc mã băm khác lần trước. */
function filesToFetch(manifestFiles, oldFiles, cachedPaths) {
  return Object.keys(manifestFiles).filter((p) => oldFiles[p] !== manifestFiles[p] || !cachedPaths.has(p));
}

self.offlineRules = { offlineRoute, siteKey, fontFileUrls, filesToFetch };

// --------------------------------------------------------------------------
// Tải sẵn theo offline-files.json
// --------------------------------------------------------------------------
const scopeUrl = (path) => new URL(path, self.registration.scope).href;

async function readMeta(cache) {
  const res = await cache.match(scopeUrl(META_PATH));
  if (!res) return { files: {}, at: 0 };
  try { return await res.json(); } catch { return { files: {}, at: 0 }; }
}

async function inBatches(items, fn) {
  const queue = items.slice();
  const workers = Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(workers);
}

async function putIfOk(cache, key, request) {
  try {
    const res = await fetch(request);
    if (!res.ok) return false;
    await cache.put(key, res);
    return true;
  } catch {
    return false;
  }
}

async function topUp() {
  const res = await fetch(scopeUrl(MANIFEST_PATH), { cache: 'no-store' });
  if (!res.ok) return;
  const manifest = await res.json();
  const cache = await caches.open(CACHE);
  const meta = await readMeta(cache);
  const files = { ...meta.files };

  const cachedPaths = new Set();
  for (const p of Object.keys(manifest.files)) {
    if (await cache.match(scopeUrl(p), { ignoreVary: true })) cachedPaths.add(p);
  }
  await inBatches(filesToFetch(manifest.files, meta.files, cachedPaths), async (p) => {
    if (await putIfOk(cache, scopeUrl(p), new Request(scopeUrl(p), { cache: 'no-cache' }))) files[p] = manifest.files[p];
  });

  // File đã bị xoá khỏi site thì bỏ khỏi cache
  for (const p of Object.keys(meta.files)) {
    if (!(p in manifest.files)) { delete files[p]; await cache.delete(scopeUrl(p)); }
  }

  for (const url of manifest.external || []) {
    let cached = await cache.match(url);
    if (!cached && await putIfOk(cache, url, new Request(url, { mode: 'cors' }))) cached = await cache.match(url);
    if (cached && new URL(url).hostname === 'fonts.googleapis.com') {
      const fonts = fontFileUrls(await cached.text());
      await inBatches(fonts, async (f) => {
        if (!(await cache.match(f))) await putIfOk(cache, f, new Request(f, { mode: 'cors' }));
      });
    }
  }

  await cache.put(scopeUrl(META_PATH), new Response(JSON.stringify({ files, at: Date.now() }), {
    headers: { 'Content-Type': 'application/json' }
  }));
}

let topUpRunning = null;
function maybeTopUp() {
  if (topUpRunning) return topUpRunning;
  topUpRunning = (async () => {
    const meta = await readMeta(await caches.open(CACHE));
    if (Date.now() - meta.at >= TOPUP_EVERY_MS) await topUp();
  })().catch(() => {}).finally(() => { topUpRunning = null; });
  return topUpRunning;
}

// --------------------------------------------------------------------------
// Chiến lược trả request
// --------------------------------------------------------------------------
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const key = siteKey(request.url);
  const network = fetch(request).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(key, res.clone()).catch(() => {});
    return res;
  });
  const cached = await cache.match(key, { ignoreVary: true });
  if (cached) {
    const late = new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS));
    return Promise.race([network.catch(() => cached), late]);
  }
  try {
    return await network;
  } catch (err) {
    // Trang chưa từng tải mà đang offline: mở trang chủ thay vì trang lỗi của trình duyệt
    if (request.mode === 'navigate') {
      const home = await cache.match(scopeUrl('index.html'), { ignoreVary: true });
      if (home) return home;
    }
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  const network = fetch(request).then((res) => {
    if (res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  });
  if (cached) {
    event.waitUntil(network.catch(() => {}));
    return cached;
  }
  return network;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(topUp().catch(() => {}));
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const route = offlineRoute(request.url, self.registration.scope);
  if (route === 'site') {
    event.respondWith(networkFirst(request));
    if (request.mode === 'navigate') event.waitUntil(maybeTopUp());
  } else if (route === 'immutable') {
    event.respondWith(cacheFirst(request));
  } else if (route === 'font-css') {
    event.respondWith(staleWhileRevalidate(request, event));
  }
});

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
