// ==========================================================================
// MYENGLISHLIB - LOCAL STORAGE MANAGER
// Handles learning progress, favorites, streaks, and daily goals
// Auto-syncs to Firestore when user is logged in
// ==========================================================================

import { markDirty, SYNC_META_KEY } from './sync.js';
import { formatStudyTime } from '../utils/format.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import {
  WORD_STATUS,
  INTERVAL_DAYS,
  RESOLVE_STREAK,
  CHECKPOINT_PASS_PERCENT,
  TOTAL_STAGES
} from './progress/policy.js';
import { createWordProgress } from './progress/word-progress.js';

// Re-export để các module cũ vẫn import từ storage.js được
export { WORD_STATUS, INTERVAL_DAYS, RESOLVE_STREAK, CHECKPOINT_PASS_PERCENT, TOTAL_STAGES };

const DEFAULT_DAILY_GOAL = 10;
const MAX_ATTEMPTS = 50;
const defaultStages = () => ({ '1': { unlocked: true, completed: false, bestScore: 0, attempts: 0 } });
const defaultStage = (stgKey) => ({ unlocked: stgKey === '1', completed: false, bestScore: 0, attempts: 0 });

export const STORAGE_KEYS = {
  LEARNED: 'myenglishlib_learned_words',
  FAVORITES: 'myenglishlib_favorite_words',
  STREAK: 'myenglishlib_daily_streak',
  LAST_DATE: 'myenglishlib_last_active_date',
  DAILY_GOAL: 'myenglishlib_daily_goal',
  TODAY_LEARNED: 'myenglishlib_today_learned_ids',
  STUDY_TIME: 'myenglishlib_study_time_seconds',
  COMPLETED_TESTS: 'myenglishlib_completed_tests',
  WORD_PROGRESS: 'myenglishlib_word_progress',
  STAGES: 'myenglishlib_stages_progress',
  ATTEMPTS: 'myenglishlib_test_attempts',
  DAILY: 'myenglishlib_daily_records'
};

export const GUEST_FLAG_KEY = 'myenglishlib_has_guest_data';
export const ACTIVE_UID_KEY = 'myenglishlib_active_uid';

// Trạng thái dở dang do từng trang tự ghi (key khai báo ở trang đó). Thuộc về người dùng
// đang đăng nhập nên resetToDefault() phải xoá hết, nếu không người dùng kế tiếp trên
// cùng thiết bị sẽ resume bài của người trước. Theme / cài đặt thiết bị thì giữ lại.
export const SESSION_KEYS = [
  'myenglishlib_active_test',             // js/pages/test-page.js (+ class html.has-active-test)
  'myenglishlib_flashcard_state',         // js/pages/flashcard-page.js
  'myenglishlib_active_mistake_practice', // js/pages/mistakes-page.js
  'myenglishlib_unlock_all_stages'        // storage.isAllStagesUnlocked()
];

// ---- Word Progress (trạng thái từ + SRS + Sổ từ sai) — logic nằm trong progress/word-progress.js ----
function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`[Storage] Lỗi lưu ${key}:`, e);
  }
}

const wordProgress = createWordProgress({
  adapter: {
    readProgress: () => readJson(STORAGE_KEYS.WORD_PROGRESS, {}),
    writeProgress: (map) => writeJson(STORAGE_KEYS.WORD_PROGRESS, map),
    readLearnedList: () => readJson(STORAGE_KEYS.LEARNED, []),
    writeLearnedList: (ids) => writeJson(STORAGE_KEYS.LEARNED, ids)
  }
});

/** Gọi khi localStorage bị thay đổi ngoài storage.js (sync từ cloud, tab khác). */
export function invalidateProgressCache() {
  wordProgress.invalidate();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === STORAGE_KEYS.WORD_PROGRESS || e.key === STORAGE_KEYS.LEARNED) {
      wordProgress.invalidate();
    }
  });
}

// Current logged-in userId (set by auth.js after login)
let _currentUserId = null;

export function setCurrentUser(userId) {
  _currentUserId = userId;
}

export function getCurrentUser() {
  return _currentUserId;
}

export function markGuestProgress() {
  if (!_currentUserId) {
    try {
      localStorage.setItem(GUEST_FLAG_KEY, 'true');
    } catch {}
  }
}

export function clearGuestProgressFlag() {
  try {
    localStorage.removeItem(GUEST_FLAG_KEY);
  } catch {}
}

export function hasGuestProgress(snapshot) {
  if (localStorage.getItem(GUEST_FLAG_KEY) === 'true') return true;
  if (!snapshot) return false;
  return (
    (Array.isArray(snapshot.learned) && snapshot.learned.length > 0) ||
    (Array.isArray(snapshot.favorites) && snapshot.favorites.length > 0) ||
    (Number(snapshot.completedTests) > 0) ||
    (Number(snapshot.studyTime) > 0) ||
    (Array.isArray(snapshot.todayLearned) && snapshot.todayLearned.length > 0) ||
    (snapshot.wordProgress && Object.keys(snapshot.wordProgress).length > 0) ||
    (Array.isArray(snapshot.attempts) && snapshot.attempts.length > 0)
  );
}

// Mọi lần ghi local đều báo cho Sync module (kể cả khi chưa biết user).
// Sync tự quyết định có đẩy lên cloud hay không, và nhớ "dirty" qua các lần tải trang.
function triggerSync() {
  try {
    markDirty();
  } catch (e) {
    // sync.js chưa khởi tạo xong (vòng import storage <-> sync) — bỏ qua an toàn
  }
}

export class StorageManager {
  constructor() {
    this.migrateLegacyData();
    wordProgress.invalidate();
    this.checkStreak();
  }

  resetToDefault() {
    try {
      localStorage.setItem(STORAGE_KEYS.LEARNED, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEYS.STREAK, '1');
      localStorage.removeItem(STORAGE_KEYS.LAST_DATE);
      localStorage.setItem(STORAGE_KEYS.DAILY_GOAL, String(DEFAULT_DAILY_GOAL));
      localStorage.setItem(STORAGE_KEYS.TODAY_LEARNED, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEYS.STUDY_TIME, '0');
      localStorage.setItem(STORAGE_KEYS.COMPLETED_TESTS, '0');
      localStorage.setItem(STORAGE_KEYS.WORD_PROGRESS, JSON.stringify({}));
      localStorage.setItem(STORAGE_KEYS.STAGES, JSON.stringify(defaultStages()));
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEYS.DAILY, JSON.stringify({}));
      wordProgress.invalidate();

      localStorage.removeItem(GUEST_FLAG_KEY);
      localStorage.removeItem(ACTIVE_UID_KEY);
      localStorage.removeItem(SYNC_META_KEY);
      localStorage.removeItem('myenglishlib_user_cache');

      localStorage.removeItem('mochi_learned_words');
      localStorage.removeItem('mochi_favorite_words');
      localStorage.removeItem('mochi_daily_streak');
      localStorage.removeItem('mochi_daily_goal');

      SESSION_KEYS.forEach(key => localStorage.removeItem(key));
      document.documentElement.classList.remove('has-active-test');
    } catch (e) {
      console.warn('[Storage] Lỗi resetToDefault:', e);
    }
  }

  migrateLegacyData() {
    try {
      // Migrate from old keys if present
      if (!localStorage.getItem(STORAGE_KEYS.LEARNED) && localStorage.getItem('mochi_learned_words')) {
        localStorage.setItem(STORAGE_KEYS.LEARNED, localStorage.getItem('mochi_learned_words'));
      }
      if (!localStorage.getItem(STORAGE_KEYS.FAVORITES) && localStorage.getItem('mochi_favorite_words')) {
        localStorage.setItem(STORAGE_KEYS.FAVORITES, localStorage.getItem('mochi_favorite_words'));
      }
      if (!localStorage.getItem(STORAGE_KEYS.STREAK) && localStorage.getItem('mochi_daily_streak')) {
        localStorage.setItem(STORAGE_KEYS.STREAK, localStorage.getItem('mochi_daily_streak'));
      }
      if (!localStorage.getItem(STORAGE_KEYS.DAILY_GOAL) && localStorage.getItem('mochi_daily_goal')) {
        localStorage.setItem(STORAGE_KEYS.DAILY_GOAL, localStorage.getItem('mochi_daily_goal'));
      }

      // Seed stages if missing
      if (!localStorage.getItem(STORAGE_KEYS.STAGES)) {
        localStorage.setItem(STORAGE_KEYS.STAGES, JSON.stringify(defaultStages()));
      }

      // Seed attempts if missing
      if (!localStorage.getItem(STORAGE_KEYS.ATTEMPTS)) {
        localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify([]));
      }

      // Migrate existing learned words to wordProgress
      let wordProgress = {};
      try {
        const storedWP = localStorage.getItem(STORAGE_KEYS.WORD_PROGRESS);
        if (storedWP) wordProgress = JSON.parse(storedWP);
      } catch {}

      const learnedList = this.getRawLearnedWords();
      let hasChange = false;
      learnedList.forEach(id => {
        const numId = Number(id);
        if (!wordProgress[numId]) {
          wordProgress[numId] = {
            status: WORD_STATUS.LEARNING,
            box: 1,
            dueAt: null,
            correctCount: 1,
            wrongCount: 0,
            consecutiveCorrect: 1,
            lastReviewedAt: Date.now(),
            lastWrongAt: null,
            firstLearnedAt: Date.now(),
            resolvedManually: false
          };
          hasChange = true;
        }
      });

      if (hasChange || !localStorage.getItem(STORAGE_KEYS.WORD_PROGRESS)) {
        localStorage.setItem(STORAGE_KEYS.WORD_PROGRESS, JSON.stringify(wordProgress));
      }
    } catch {
      // ignore
    }
  }

  getRawLearnedWords() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.LEARNED);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  // ========================================================================
  // WORD PROGRESS & SRS & SỔ TỪ SAI — facade, logic ở progress/word-progress.js
  // ========================================================================

  getLearnedWords() {
    return wordProgress.learnedIds();
  }

  isWordLearned(id) {
    return wordProgress.isLearned(id);
  }

  getAllWordProgress() {
    return wordProgress.all();
  }

  getWordProgress(id) {
    return wordProgress.get(id);
  }

  /**
   * Lọc danh sách từ theo trạng thái học, O(n).
   * @param {Array<{id:number}>} words
   * @param {'all'|'learned'|'unlearned'|'due'|'mistakes'} status — 'due' trả về theo thứ tự quá hạn nhiều nhất trước
   */
  filterWordsByStatus(words, status) {
    return wordProgress.filterByStatus(words, status);
  }

  /** action: 'view' | 'correct' | 'wrong' */
  recordWordInteraction(id, action, details = {}) {
    const result = wordProgress.record(id, action);
    if (!result) return null;
    const numId = Number(id);
    if (result.newlyLearned) this.recordTodayLearned(numId);

    markGuestProgress();
    triggerSync();
    eventBus.emit(EVENTS.WORD_PROGRESS_UPDATED, { id: numId, record: result.record, action, details });
    return result.record;
  }

  getDueReviewWords() {
    return wordProgress.dueIds();
  }

  getDueReviewCount() {
    return wordProgress.dueIds().length;
  }

  getMistakeWordIds() {
    return wordProgress.mistakeIds();
  }

  getAllMistakes() {
    return wordProgress.mistakes();
  }

  getMistakeStats() {
    return wordProgress.mistakeStats();
  }

  // ========================================================================
  // STAGES & ATTEMPTS
  // ========================================================================

  getStagesData() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.STAGES);
      return data ? JSON.parse(data) : defaultStages();
    } catch {
      return defaultStages();
    }
  }

  getStageData(stageId) {
    const stages = this.getStagesData();
    const stgKey = String(stageId);
    return stages[stgKey] || defaultStage(stgKey);
  }

  saveStageData(stageId, data) {
    const stages = this.getStagesData();
    const stgKey = String(stageId);
    stages[stgKey] = {
      ...(stages[stgKey] || defaultStage(stgKey)),
      ...data
    };
    try {
      localStorage.setItem(STORAGE_KEYS.STAGES, JSON.stringify(stages));
    } catch (e) {}
    markGuestProgress();
    triggerSync();
    return stages[stgKey];
  }

  isAllStagesUnlocked() {
    return localStorage.getItem('myenglishlib_unlock_all_stages') === 'true';
  }

  toggleUnlockAllStages(state) {
    const nextState = state !== undefined ? !!state : !this.isAllStagesUnlocked();
    if (nextState) {
      localStorage.setItem('myenglishlib_unlock_all_stages', 'true');
    } else {
      localStorage.removeItem('myenglishlib_unlock_all_stages');
    }
    eventBus.emit(EVENTS.STAGES_UPDATED);
    return nextState;
  }

  isStageUnlocked(stageId) {
    const num = Number(stageId);
    if (num <= 1) return true;
    if (this.isAllStagesUnlocked()) return true;

    const stages = this.getStagesData();
    const stg = stages[String(num)];
    if (stg && stg.unlocked) return true;

    // Tự động mở khóa nếu chặng trước đã hoàn thành checkpoint
    const prevStg = stages[String(num - 1)];
    if (prevStg && prevStg.completed) {
      this.saveStageData(num, { unlocked: true });
      return true;
    }

    return false;
  }

  finishStageCheckpoint(stageId, score, total) {
    const numStage = Number(stageId);
    const totalQ = Number(total) || 20;
    const correctQ = Number(score) || 0;
    const percent = Math.round((correctQ / totalQ) * 100);
    const passed = percent >= CHECKPOINT_PASS_PERCENT;

    const currentStageData = this.getStageData(numStage);
    const attempts = (currentStageData.attempts || 0) + 1;
    const bestScore = Math.max(currentStageData.bestScore || 0, percent);
    const completed = currentStageData.completed || passed;

    this.saveStageData(numStage, {
      unlocked: true,
      completed,
      bestScore,
      attempts,
      lastAttemptAt: Date.now()
    });

    let nextStageUnlocked = false;
    if (passed && numStage < TOTAL_STAGES) {
      this.saveStageData(numStage + 1, { unlocked: true });
      nextStageUnlocked = true;
    }

    this.recordAttempt({
      type: 'checkpoint',
      stage: numStage,
      score: correctQ,
      total: totalQ,
      percentage: percent,
      passed
    });

    eventBus.emit(EVENTS.CHECKPOINT_FINISHED, { stage: numStage, passed, percent, score: correctQ, total: totalQ });
    return { passed, percent, nextStageUnlocked, nextStage: numStage + 1 };
  }

  getAttempts() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ATTEMPTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  recordAttempt(attempt) {
    let attempts = this.getAttempts();
    const record = {
      id: 'att_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      timestamp: Date.now(),
      ...attempt
    };
    attempts.unshift(record);
    if (attempts.length > MAX_ATTEMPTS) {
      attempts = attempts.slice(0, MAX_ATTEMPTS);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(attempts));
    } catch (e) {}
    markGuestProgress();
    triggerSync();
    return record;
  }

  recordTodayLearned(id) {
    try {
      const today = new Date().toDateString();
      const lastDate = localStorage.getItem(STORAGE_KEYS.LAST_DATE);
      let list = [];
      if (lastDate === today) {
        const stored = localStorage.getItem(STORAGE_KEYS.TODAY_LEARNED);
        list = stored ? JSON.parse(stored) : [];
      }
      if (!list.includes(id)) {
        list.push(id);
      }
      localStorage.setItem(STORAGE_KEYS.TODAY_LEARNED, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  getTodayLearnedCount() {
    try {
      const today = new Date().toDateString();
      const lastDate = localStorage.getItem(STORAGE_KEYS.LAST_DATE);
      if (lastDate !== today) return 0;
      const stored = localStorage.getItem(STORAGE_KEYS.TODAY_LEARNED);
      const list = stored ? JSON.parse(stored) : [];
      return list.length;
    } catch {
      return 0;
    }
  }

  getDailyGoal() {
    return parseInt(localStorage.getItem(STORAGE_KEYS.DAILY_GOAL) || String(DEFAULT_DAILY_GOAL), 10);
  }

  setDailyGoal(amount) {
    localStorage.setItem(STORAGE_KEYS.DAILY_GOAL, amount.toString());
    triggerSync();
    return amount;
  }

  getFavorites() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.FAVORITES);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  isFavorite(id) {
    return this.getFavorites().includes(id);
  }

  toggleFavorite(id) {
    let list = this.getFavorites();
    if (list.includes(id)) {
      list = list.filter(item => item !== id);
    } else {
      list.push(id);
    }
    localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(list));
    markGuestProgress();
    triggerSync();
    return list.includes(id);
  }

  getXP() {
    return 0;
  }

  addXP() {
    return 0;
  }

  getStreak() {
    return parseInt(localStorage.getItem(STORAGE_KEYS.STREAK) || '1', 10);
  }

  checkStreak() {
    const today = new Date().toDateString();
    const lastDate = localStorage.getItem(STORAGE_KEYS.LAST_DATE);

    if (!lastDate) {
      localStorage.setItem(STORAGE_KEYS.LAST_DATE, today);
      localStorage.setItem(STORAGE_KEYS.STREAK, '1');
      return 1;
    }

    if (lastDate === today) {
      return this.getStreak();
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (yesterday.toDateString() === lastDate) {
      const newStreak = this.getStreak() + 1;
      localStorage.setItem(STORAGE_KEYS.STREAK, newStreak.toString());
      localStorage.setItem(STORAGE_KEYS.LAST_DATE, today);
      triggerSync();
      return newStreak;
    } else {
      localStorage.setItem(STORAGE_KEYS.STREAK, '1');
      localStorage.setItem(STORAGE_KEYS.LAST_DATE, today);
      triggerSync();
      return 1;
    }
  }

  // ---- Study Time Tracker (tính bằng giây) ----
  getStudyTime() {
    return parseInt(localStorage.getItem(STORAGE_KEYS.STUDY_TIME) || '0', 10);
  }

  addStudyTime(seconds) {
    if (!seconds || seconds <= 0) return this.getStudyTime();
    const current = this.getStudyTime();
    const updated = current + Math.round(seconds);
    localStorage.setItem(STORAGE_KEYS.STUDY_TIME, updated.toString());
    markGuestProgress();
    triggerSync();
    return updated;
  }

  setStudyTime(seconds) {
    localStorage.setItem(STORAGE_KEYS.STUDY_TIME, (seconds || 0).toString());
    triggerSync();
  }

  getFormattedStudyTime(customSeconds = null) {
    const totalSec = customSeconds !== null ? customSeconds : this.getStudyTime();
    return formatStudyTime(totalSec);
  }

  // ---- Completed Tests Tracker ----
  getCompletedTestsCount() {
    return parseInt(localStorage.getItem(STORAGE_KEYS.COMPLETED_TESTS) || '0', 10);
  }

  incrementCompletedTests() {
    const current = this.getCompletedTestsCount();
    const updated = current + 1;
    localStorage.setItem(STORAGE_KEYS.COMPLETED_TESTS, updated.toString());
    markGuestProgress();
    triggerSync();
    eventBus.emit(EVENTS.TEST_COMPLETED, { count: updated });
    return updated;
  }

  setCompletedTestsCount(count) {
    localStorage.setItem(STORAGE_KEYS.COMPLETED_TESTS, (count || 0).toString());
    triggerSync();
  }
}

export const storage = new StorageManager();

/**
 * Shared helper to update header streak and learned count across all pages
 */
export function updateHeaderStats() {
  const streakEl = document.getElementById('statStreak');
  const learnedEl = document.getElementById('statLearnedCount');
  if (streakEl) streakEl.textContent = storage.getStreak();
  if (learnedEl) learnedEl.textContent = storage.getLearnedWords().length;

  const mistakesCount = storage.getMistakeWordIds().length;
  const mistakeCountEls = document.querySelectorAll('.badge-mistakes-count, #statMistakesCount');
  mistakeCountEls.forEach(el => {
    el.textContent = mistakesCount;
    if (el.classList.contains('nav-badge-auto-hide')) {
      el.style.display = mistakesCount > 0 ? 'inline-flex' : 'none';
    }
  });
}
