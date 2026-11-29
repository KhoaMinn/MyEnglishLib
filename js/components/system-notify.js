// ==========================================================================
// MYENGLISHLIB - GỬI THÔNG BÁO HỆ THỐNG
// notifySystem(): gửi khi người dùng đã bật "Thông Báo", trình duyệt đã cấp quyền và tab
// đang ẩn; nếu đang nhìn trang thì không gửi (trang tự hiện toast/đổi màn như cũ).
// Gửi qua service worker (registration.showNotification): Android không cho `new Notification`.
// Cũng chạy nhắc ôn: app ẩn liền ≥ 30 phút và còn từ đến hạn → nhắc, tối đa một lần mỗi ngày.
// Luật thuần ở js/core/notify-prefs.js. Không push từ server (ADR 0009).
// ==========================================================================

import { notifyPrefs, canNotify, shouldRemindReview } from '../core/notify-prefs.js';

const ICON = 'icons/icon-192.png';
const REVIEW_CHECK_MS = 60 * 1000;   // tab ẩn bị trình duyệt hãm timer còn khoảng 1 lần/phút

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
}

export function notificationPermission() {
  return notificationsSupported() ? Notification.permission : 'default';
}

/** Đăng ký service worker một lần cho cả trang (cần cho cài ứng dụng và thông báo) */
let _registration = null;
export function registerServiceWorker() {
  if (_registration) return _registration;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null);
  _registration = navigator.serviceWorker.register('sw.js').catch((e) => {
    console.error('[Notify] Không đăng ký được service worker:', e);
    return null;
  });
  return _registration;
}

/** Hiện ngay một thông báo hệ thống (không xét tab ẩn hay công tắc). Trả về true nếu đã hiện. */
export async function showSystemNotification({ title, body, url, tag }) {
  if (notificationPermission() !== 'granted') return false;
  try {
    await registerServiceWorker();
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, { body, tag, icon: ICON, badge: ICON, data: { url: url || location.href } });
    return true;
  } catch (e) {
    console.error('[Notify] Không hiện được thông báo:', e);
    return false;
  }
}

/**
 * Gửi thông báo hệ thống nếu người dùng đã bật và đang không nhìn trang.
 * @param {{ title: string, body: string, url?: string, tag?: string }} n  url mặc định là trang hiện tại
 * @returns {Promise<boolean>} true nếu đã gửi
 */
export function notifySystem(n) {
  const ok = canNotify({
    enabled: notifyPrefs.isEnabled(),
    permission: notificationPermission(),
    hidden: typeof document !== 'undefined' && document.hidden
  });
  return ok ? showSystemNotification(n) : Promise.resolve(false);
}

// ---------------------------------------------------------------- nhắc ôn
let hiddenSince = null;

async function dueCount() {
  try {
    const { storage } = await import('../core/storage.js');
    return storage.getDueReviewCount();
  } catch (e) {
    return 0;
  }
}

async function checkReviewReminder() {
  if (!document.hidden || !notifyPrefs.isEnabled()) return;
  const now = Date.now();
  const prefs = notifyPrefs.get();
  // đọc số từ đến hạn chỉ khi các điều kiện rẻ đã qua
  if (!shouldRemindReview({ hiddenSinceMs: hiddenSince, nowMs: now, dueCount: 1, lastReviewReminder: prefs.lastReviewReminder })) return;
  const count = await dueCount();
  if (!shouldRemindReview({ hiddenSinceMs: hiddenSince, nowMs: now, dueCount: count, lastReviewReminder: notifyPrefs.get().lastReviewReminder })) return;
  notifyPrefs.markReviewReminded(now);   // ghi trước khi gửi: tab khác kiểm tra cùng lúc sẽ thấy đã nhắc
  await notifySystem({
    title: 'Từ vựng nhớ bạn nè!',
    body: `${count} từ đang ngóng bạn ghé ôn đó. Chỉ vài phút thôi!`,
    url: 'test.html?mode=srs&autostart=1',
    tag: 'review-reminder'
  });
}

function setupReviewReminder() {
  if (!notificationsSupported()) return;
  hiddenSince = document.hidden ? Date.now() : null;
  document.addEventListener('visibilitychange', () => {
    hiddenSince = document.hidden ? Date.now() : null;
  });
  setInterval(checkReviewReminder, REVIEW_CHECK_MS);
}

if (typeof document !== 'undefined') setupReviewReminder();
