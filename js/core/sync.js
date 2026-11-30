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
import { normalizeSnapshot, buildProgressDoc, mergeSameUser } from './sync/merge.js';
import { BACKUP_KEY, makeBackup, readBackup, isBackupStale } from './sync/backup.js';
import { buildLeaderboardPayload } from './leaderboard-rank.js';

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
    // Payload dựng trong merge.js, khớp firestore.rules (users/{userId}/data/{document})
    await setDoc(doc(db, 'users', uid, 'data', 'progress'), buildProgressDoc(snapshot));
  },

  async saveLeaderboard(user, stats) {
    // Payload dựng trong leaderboard-rank.js, khớp firestore.rules (leaderboard/{userId})
    // Ghi cả document (không merge): payload đã đủ mọi trường, và một doc cũ có trường lạ
    // sẽ không làm rules (`hasOnly`) từ chối mọi lần ghi sau đó.
    await setDoc(doc(db, 'leaderboard', user.uid), buildLeaderboardPayload(user, stats));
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
      // Lần đầu chạy phiên bản mới (bản cũ không có meta): có thể máy còn thay đổi chưa
      // đẩy lên cloud, nên coi là "dirty" để GỘP với cloud thay vì để cloud ghi đè.
      const activeUid = localStorage.getItem(ACTIVE_UID_KEY) || null;
      return { uid: activeUid, dirty: !!activeUid };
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

/**
 * Gọi TRƯỚC khi xoá tiến độ trên máy lúc đăng xuất: nếu còn thay đổi chưa đẩy lên cloud
 * thì giữ một bản sao để lần đăng nhập sau của đúng tài khoản đó gộp lại.
 */
export function backupUnsyncedProgress() {
  try {
    const backup = makeBackup(localStore.readMeta(), getLocalSnapshot());
    if (backup) localStorage.setItem(BACKUP_KEY, JSON.stringify(backup));
  } catch (err) {
    console.warn('[Sync] Không thể sao lưu tiến độ chưa đồng bộ:', err.message);
  }
}

/** Gộp bản sao lưu (nếu thuộc `uid`) vào dữ liệu trên máy rồi đánh dấu dirty để engine gộp với cloud. */
function restoreUnsyncedBackup(uid) {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return;
    const saved = readBackup(raw, uid);
    if (!saved) {
      if (isBackupStale(raw)) localStorage.removeItem(BACKUP_KEY);
      return; // của tài khoản khác: giữ nguyên
    }
    applySnapshotToLocal(mergeSameUser(getLocalSnapshot(), saved));
    localStore.writeMeta({ ...localStore.readMeta(), uid, dirty: true });
    localStorage.removeItem(BACKUP_KEY);
  } catch (err) {
    console.warn('[Sync] Không thể khôi phục bản sao lưu:', err.message);
  }
}

/** Bắt đầu đồng bộ cho user vừa đăng nhập. Trả về { status: 'synced' | 'offline' } */
export function startSync(user) {
  _currentUid = user.uid;
  restoreUnsyncedBackup(user.uid);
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
