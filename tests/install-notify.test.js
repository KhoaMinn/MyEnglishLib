import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { installMode, isIosDevice } from '../js/core/install-state.js';
import {
  createNotifyPrefs, parseNotifyPrefs, notifyState, canNotify, shouldRemindReview, localDayKey,
  NOTIFY_PREFS_KEY, DEFAULT_NOTIFY_PREFS, REVIEW_REMIND_HIDDEN_MS
} from '../js/core/notify-prefs.js';

function memoryStore(init = {}) {
  const data = new Map(Object.entries(init));
  return { data, getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

describe('cài ứng dụng', () => {
  test('đang chạy app đã cài thì ẩn mục cài, dù trình duyệt có hộp cài', () => {
    assert.equal(installMode({ standalone: true, hasPrompt: true, isIos: false }), 'installed');
    assert.equal(installMode({ standalone: true, hasPrompt: false, isIos: true }), 'installed');
  });

  test('có hộp cài của trình duyệt thì dùng nó; iOS và trình duyệt khác thì hướng dẫn', () => {
    assert.equal(installMode({ standalone: false, hasPrompt: true, isIos: false }), 'prompt');
    assert.equal(installMode({ standalone: false, hasPrompt: false, isIos: true }), 'ios-guide');
    assert.equal(installMode({ standalone: false, hasPrompt: false, isIos: false }), 'manual-guide');
  });

  test('nhận ra iPhone và iPadOS (báo là MacIntel có cảm ứng), không nhầm máy Mac', () => {
    assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }), true);
    assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }), true);
    assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 }), false);
    assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', platform: 'Linux armv8l', maxTouchPoints: 5 }), false);
    assert.equal(isIosDevice(), false);
  });
});

describe('công tắc thông báo', () => {
  test('mặc định tắt; dữ liệu hỏng về mặc định', () => {
    assert.deepEqual(createNotifyPrefs(memoryStore()).get(), DEFAULT_NOTIFY_PREFS);
    assert.deepEqual(createNotifyPrefs(null).get(), DEFAULT_NOTIFY_PREFS);
    assert.deepEqual(parseNotifyPrefs('{oops'), DEFAULT_NOTIFY_PREFS);
    assert.deepEqual(parseNotifyPrefs('[true]'), DEFAULT_NOTIFY_PREFS);
    assert.deepEqual(parseNotifyPrefs('{"enabled":"yes","lastReviewReminder":"hôm qua"}'), DEFAULT_NOTIFY_PREFS);
  });

  test('bật/tắt lưu lại, báo người nghe, tab khác đọc cùng store thấy ngay', () => {
    const store = memoryStore();
    const prefs = createNotifyPrefs(store);
    const heard = [];
    const off = prefs.subscribe(p => heard.push(p.enabled));
    prefs.setEnabled(true);
    assert.equal(prefs.isEnabled(), true);
    assert.equal(JSON.parse(store.data.get(NOTIFY_PREFS_KEY)).enabled, true);
    off();
    prefs.setEnabled(false);
    assert.deepEqual(heard, [true]);
    assert.equal(createNotifyPrefs(store).isEnabled(), false);
  });

  test('ghi ngày đã nhắc ôn mà không đổi công tắc', () => {
    const prefs = createNotifyPrefs(memoryStore());
    prefs.setEnabled(true);
    const now = new Date(2026, 10, 29, 21, 15).getTime();
    prefs.markReviewReminded(now);
    assert.deepEqual(prefs.get(), { enabled: true, lastReviewReminder: '2026-11-29' });
  });

  test('trạng thái công tắc theo quyền trình duyệt', () => {
    const base = { supported: true, permission: 'default', enabled: false, isIos: false, standalone: false };
    assert.equal(notifyState(base), 'off');
    assert.equal(notifyState({ ...base, permission: 'granted', enabled: true }), 'on');
    assert.equal(notifyState({ ...base, permission: 'granted', enabled: false }), 'off');
    // đã bật trong app nhưng quyền bị thu hồi / chưa cấp → coi như tắt, bị chặn thì báo chặn
    assert.equal(notifyState({ ...base, permission: 'default', enabled: true }), 'off');
    assert.equal(notifyState({ ...base, permission: 'denied', enabled: true }), 'blocked');
    assert.equal(notifyState({ ...base, supported: false }), 'unsupported');
    assert.equal(notifyState({ ...base, supported: false, isIos: true }), 'ios-needs-install');
    assert.equal(notifyState({ ...base, supported: false, isIos: true, standalone: true }), 'unsupported');
  });

  test('chỉ gửi khi đã bật, có quyền và tab đang ẩn', () => {
    assert.equal(canNotify({ enabled: true, permission: 'granted', hidden: true }), true);
    assert.equal(canNotify({ enabled: true, permission: 'granted', hidden: false }), false);
    assert.equal(canNotify({ enabled: false, permission: 'granted', hidden: true }), false);
    assert.equal(canNotify({ enabled: true, permission: 'default', hidden: true }), false);
  });
});

describe('nhắc ôn', () => {
  const now = new Date(2026, 10, 29, 20, 0).getTime();
  const base = { hiddenSinceMs: now - REVIEW_REMIND_HIDDEN_MS, nowMs: now, dueCount: 12, lastReviewReminder: null };

  test('ẩn đủ 30 phút, còn từ đến hạn, hôm nay chưa nhắc → nhắc', () => {
    assert.equal(shouldRemindReview(base), true);
    assert.equal(shouldRemindReview({ ...base, lastReviewReminder: '2026-11-28' }), true);
  });

  test('không nhắc khi đang nhìn trang, ẩn chưa đủ lâu, hết từ cần ôn, hoặc đã nhắc hôm nay', () => {
    assert.equal(shouldRemindReview({ ...base, hiddenSinceMs: null }), false);
    assert.equal(shouldRemindReview({ ...base, hiddenSinceMs: now - REVIEW_REMIND_HIDDEN_MS + 1000 }), false);
    assert.equal(shouldRemindReview({ ...base, dueCount: 0 }), false);
    assert.equal(shouldRemindReview({ ...base, lastReviewReminder: localDayKey(now) }), false);
  });

  test('ngày tính theo giờ máy', () => {
    assert.equal(localDayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
    assert.equal(localDayKey(new Date(2026, 0, 6, 0, 1).getTime()), '2026-01-06');
  });
});
