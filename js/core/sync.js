// ==========================================================================
// MYENGLISHLIB - CLOUD SYNC (browser composition)
// Ghép Sync engine (js/core/sync/engine.js) với:
//   - Firestore port  : users/{uid}/data/progress + leaderboard/{uid}
//   - localStorage store
//   - các sự kiện trình duyệt (pagehide, visibilitychange, online)
// Toàn bộ logic merge / debounce / retry nằm trong engine.js + merge.js.
// ==========================================================================

import { db } from './firebase.js';
import {
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

import { STORAGE_KEYS, ACTIVE_UID_KEY, hasGuestProgress, invalidateProgressCache } from './storage.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { createSyncEngine } from './sync/engine.js';
import { normalizeSnapshot, SNAPSHOT_KEYS } from './sync/merge.js';

export const SYNC_META_KEY = 'myenglishlib_sync_meta';

// ---- Firestore port ----
const firestorePort = {
  async load(uid) {
    const snap = await getDoc(doc(db, 'users', uid, 'data', 'progress'));
    return snap.exists() ? snap.data() : null;
  },

  async save(uid, snapshot) {
    // Tab khác đã đăng xuất / đổi tài khoản -> localStorage không còn là của uid này
    if (localStorage.getItem(ACTIVE_UID_KEY) !== uid) {
      throw new Error('Tài khoản trên máy đã thay đổi, bỏ qua lần ghi');
    }
    const data = {};
    for (const key of SNAPSHOT_KEYS) data[key] = snapshot[key];
    data.updatedAt = Date.now();
    await setDoc(doc(db, 'users', uid, 'data', 'progress'), data);
  },

  async saveLeaderboard(user, stats) {
    await setDoc(doc(db, 'leaderboard', user.uid), {
      uid: user.uid,
      displayName: user.displayName || 'Học viên',
      photoURL: user.photoURL || '',
      learnedCount: stats.learnedCount,
      studyTimeSeconds: stats.studyTimeSeconds,
      completedTests: stats.completedTests,
      streak: stats.streak,
      badge: stats.badge,
      updatedAt: Date.now(),
      lastActive: Date.now()
    }, { merge: true });
    eventBus.emit(EVENTS.LEADERBOARD_SYNCED);
  }
};

// ---- localStorage <-> snapshot ----
export function getLocalSnapshot() {
  const parse = (key, fallback) => {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch { return fallback; }
  };

  return normalizeSnapshot({
    learned: parse(STORAGE_KEYS.LEARNED, []),
    favorites: parse(STORAGE_KEYS.FAVORITES, []),
    streak: parseInt(localStorage.getItem(STORAGE_KEYS.STREAK) || '1', 10),
    lastDate: localStorage.getItem(STORAGE_KEYS.LAST_DATE) || '',
    dailyGoal: parseInt(localStorage.getItem(STORAGE_KEYS.DAILY_GOAL) || '10', 10),
    todayLearned: parse(STORAGE_KEYS.TODAY_LEARNED, []),
    studyTime: parseInt(localStorage.getItem(STORAGE_KEYS.STUDY_TIME) || '0', 10),
    completedTests: parseInt(localStorage.getItem(STORAGE_KEYS.COMPLETED_TESTS) || '0', 10),
    wordProgress: parse(STORAGE_KEYS.WORD_PROGRESS, {}),
    stages: parse(STORAGE_KEYS.STAGES, null),
    attempts: parse(STORAGE_KEYS.ATTEMPTS, [])
  });
}

export function applySnapshotToLocal(snapshot) {
  const s = normalizeSnapshot(snapshot);
  try {
    localStorage.setItem(STORAGE_KEYS.LEARNED, JSON.stringify(s.learned));
    localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(s.favorites));
    localStorage.setItem(STORAGE_KEYS.STREAK, String(s.streak));
    if (s.lastDate) localStorage.setItem(STORAGE_KEYS.LAST_DATE, s.lastDate);
    else localStorage.removeItem(STORAGE_KEYS.LAST_DATE);
    localStorage.setItem(STORAGE_KEYS.DAILY_GOAL, String(s.dailyGoal));
    localStorage.setItem(STORAGE_KEYS.TODAY_LEARNED, JSON.stringify(s.todayLearned));
    localStorage.setItem(STORAGE_KEYS.STUDY_TIME, String(s.studyTime));
    localStorage.setItem(STORAGE_KEYS.COMPLETED_TESTS, String(s.completedTests));
    localStorage.setItem(STORAGE_KEYS.WORD_PROGRESS, JSON.stringify(s.wordProgress));
    localStorage.setItem(STORAGE_KEYS.STAGES, JSON.stringify(s.stages));
    localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(s.attempts));
  } catch (err) {
    console.warn('[Sync] Không thể ghi snapshot xuống localStorage:', err.message);
  }
  invalidateProgressCache();
}

const localStore = {
  getSnapshot: getLocalSnapshot,
  applySnapshot: applySnapshotToLocal,
  hasGuestProgress: (snapshot) => hasGuestProgress(snapshot),

  readMeta() {
    try {
      const raw = localStorage.getItem(SYNC_META_KEY);
      if (raw) {
        const meta = JSON.parse(raw);
        if (meta && typeof meta === 'object') return meta;
      }
      // Lần đầu chạy phiên bản mới: coi tài khoản đang active là "đã đồng bộ"
      return { uid: localStorage.getItem(ACTIVE_UID_KEY) || null, dirty: false };
    } catch {
      return { uid: null, dirty: false };
    }
  },

  writeMeta(meta) {
    try {
      localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
      if (meta.uid) localStorage.setItem(ACTIVE_UID_KEY, meta.uid);
    } catch {}
  }
};

// ---- Engine instance ----
const engine = createSyncEngine({
  port: firestorePort,
  store: localStore,
  logger: console
});

let _currentUid = null;

/** Bắt đầu đồng bộ cho user vừa đăng nhập. Trả về { status: 'synced' | 'offline' } */
export function startSync(user) {
  _currentUid = user.uid;
  return engine.start({
    uid: user.uid,
    displayName: user.displayName,
    photoURL: user.photoURL
  });
}

/** Gọi mỗi khi dữ liệu local thay đổi (storage.js gọi tự động). */
export function markDirty() {
  engine.markDirty();
}

/** Đẩy ngay thay đổi đang chờ lên cloud. Không bao giờ reject. */
export function flushSync(options) {
  return engine.flush(options);
}

/** Dừng đồng bộ (khi đăng xuất). */
export function stopSync() {
  _currentUid = null;
  engine.stop();
}

export function getSyncStatus() {
  return engine.getStatus();
}

// ---- Browser lifecycle ----
if (typeof window !== 'undefined') {
  // Rời trang / chuyển tab: đẩy ngay thay đổi còn trong debounce
  window.addEventListener('pagehide', () => { engine.flush(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') engine.flush();
  });
  // Có mạng trở lại: thử đồng bộ lại
  window.addEventListener('online', () => { engine.retry(); });
  // Tab khác đăng xuất (resetToDefault xoá ACTIVE_UID) -> dừng ghi để không đè dữ liệu rỗng lên cloud
  window.addEventListener('storage', (e) => {
    if (!_currentUid) return;
    if (e.key !== null && e.key !== ACTIVE_UID_KEY) return;
    if (localStorage.getItem(ACTIVE_UID_KEY) !== _currentUid) stopSync();
  });
}
