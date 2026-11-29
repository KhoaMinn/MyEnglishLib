// ==========================================================================
// MYENGLISHLIB - THÔNG BÁO HỆ THỐNG (pure)
// Công tắc "Thông Báo" trong menu tài khoản, lưu trên máy (quyền thông báo vốn theo từng
// thiết bị, nên không đồng bộ tài khoản). Chỉ gửi khi app đang mở mà tab bị ẩn;
// không có push từ server (docs/adr/0009-pwa-install-without-offline.md).
// Không đụng window/DOM: store (getItem/setItem) truyền vào để test thay được.
// ==========================================================================

export const NOTIFY_PREFS_KEY = 'myenglishlib_notify_prefs';
/** Nhắc ôn khi app bị ẩn liền từ chừng này trở lên */
export const REVIEW_REMIND_HIDDEN_MS = 30 * 60 * 1000;
export const DEFAULT_NOTIFY_PREFS = Object.freeze({ enabled: false, lastReviewReminder: null });

/** Ngày theo giờ máy, dạng 'YYYY-MM-DD' (nhắc ôn tối đa một lần mỗi ngày) */
export function localDayKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Chuỗi đã lưu → { enabled, lastReviewReminder }. Dữ liệu hỏng → mặc định (tắt). */
export function parseNotifyPrefs(raw) {
  const prefs = { ...DEFAULT_NOTIFY_PREFS };
  let saved = null;
  if (raw) {
    try { saved = JSON.parse(raw); } catch (e) { saved = null; }
  }
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    if (typeof saved.enabled === 'boolean') prefs.enabled = saved.enabled;
    if (typeof saved.lastReviewReminder === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.lastReviewReminder)) {
      prefs.lastReviewReminder = saved.lastReviewReminder;
    }
  }
  return prefs;
}

/**
 * Trạng thái công tắc trong menu:
 * 'unsupported'       — trình duyệt không có thông báo
 * 'ios-needs-install' — iOS chỉ cho thông báo khi đã cài app
 * 'blocked'           — người dùng đã chặn quyền trong trình duyệt
 * 'on' / 'off'
 * @param {{ supported: boolean, permission: 'default'|'granted'|'denied', enabled: boolean, isIos: boolean, standalone: boolean }} env
 */
export function notifyState({ supported, permission, enabled, isIos, standalone }) {
  if (!supported) return isIos && !standalone ? 'ios-needs-install' : 'unsupported';
  if (permission === 'denied') return 'blocked';
  return enabled && permission === 'granted' ? 'on' : 'off';
}

/** Có gửi thông báo hệ thống ngay lúc này không: đã bật, có quyền, và người dùng không nhìn trang */
export function canNotify({ enabled, permission, hidden }) {
  return !!enabled && permission === 'granted' && !!hidden;
}

/**
 * Nhắc ôn: đã ẩn liền ≥ 30 phút, còn từ đến hạn, hôm nay chưa nhắc.
 * @param {{ hiddenSinceMs: number|null, nowMs: number, dueCount: number, lastReviewReminder: string|null }} input
 */
export function shouldRemindReview({ hiddenSinceMs, nowMs, dueCount, lastReviewReminder }) {
  if (hiddenSinceMs == null || !(dueCount > 0)) return false;
  if (nowMs - hiddenSinceMs < REVIEW_REMIND_HIDDEN_MS) return false;
  return lastReviewReminder !== localDayKey(nowMs);
}

function browserStore() {
  try {
    return globalThis.localStorage || null;
  } catch (e) {
    return null;                    // chế độ riêng tư / bị chặn bộ nhớ
  }
}

/**
 * @param {{ getItem(k:string): string|null, setItem(k:string, v:string): void } | null} [store]
 */
export function createNotifyPrefs(store) {
  const getStore = () => (store === undefined ? browserStore() : store);
  const read = () => {
    try { return getStore()?.getItem(NOTIFY_PREFS_KEY) ?? null; } catch (e) { return null; }
  };
  const listeners = new Set();
  const write = (next) => {
    try { getStore()?.setItem(NOTIFY_PREFS_KEY, JSON.stringify(next)); } catch (e) {}
    listeners.forEach(fn => { try { fn(next); } catch (e) {} });
    return next;
  };

  const api = {
    get() {
      return parseNotifyPrefs(read());
    },
    isEnabled() {
      return api.get().enabled;
    },
    setEnabled(on) {
      return write({ ...api.get(), enabled: !!on });
    },
    /** Ghi đã nhắc ôn hôm nay (dùng chung mọi tab qua localStorage, nên nhiều tab vẫn chỉ nhắc một lần) */
    markReviewReminded(nowMs) {
      return write({ ...api.get(), lastReviewReminder: localDayKey(nowMs) });
    },
    /** fn(prefs) mỗi khi đổi trong tab này; trả về hàm huỷ */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
  return api;
}

/** Bản dùng chung của trang (localStorage) */
export const notifyPrefs = createNotifyPrefs();
