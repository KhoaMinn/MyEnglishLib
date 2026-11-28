// ==========================================================================
// MYENGLISHLIB - SMART ACTIVE STUDY TIMER
// Tự động đếm thời gian học tập thực tế của người dùng
// Chỉ đếm khi tab đang hiện + có focus + còn thao tác trong 60s (Anti-AFK).
// Đếm theo timestamp (study-clock.js), không theo số lần setInterval nổ.
// ==========================================================================

import { storage } from './storage.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { createStudyClock } from './study-clock.js';

const IDLE_TIMEOUT_MS = 60 * 1000; // 60 giây không tương tác -> xem như AFK
const MAX_GAP_MS = 5 * 1000;       // Gián đoạn dài hơn (ngủ máy, treo) chỉ tính tối đa 5s
const FLUSH_INTERVAL_SEC = 15;     // Lưu vào storage mỗi 15 giây
const TICK_MS = 1000;

class StudyTimer {
  constructor() {
    this.clock = createStudyClock({ idleMs: IDLE_TIMEOUT_MS, maxGapMs: MAX_GAP_MS });
    this.timerId = null;

    this.init();
  }

  init() {
    this.bindActivityListeners();
    this.bindVisibilityListeners();
    this.bindUnloadListener();
    this.startHeartbeat();
  }

  bindActivityListeners() {
    const onUserActive = () => this.clock.activity();

    ['mousemove', 'keydown', 'touchstart', 'scroll', 'click'].forEach(evt => {
      window.addEventListener(evt, onUserActive, { passive: true });
    });
    // Quay lại tab / cửa sổ cũng là một lần thao tác
    window.addEventListener('focus', onUserActive);
  }

  bindVisibilityListeners() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.clock.activity();
      } else {
        // Tab bị ẩn -> flush ngay số giây đã tích lũy
        this.flush();
      }
    });
  }

  bindUnloadListener() {
    // pagehide tin cậy hơn beforeunload (đặc biệt trên mobile / bfcache)
    window.addEventListener('pagehide', () => this.flush());
  }

  startHeartbeat() {
    if (this.timerId) clearInterval(this.timerId);

    this.timerId = setInterval(() => {
      const counted = this.clock.tick({
        visible: document.visibilityState === 'visible',
        focused: document.hasFocus()
      });
      if (counted <= 0) return;

      if (this.clock.peekSeconds() >= FLUSH_INTERVAL_SEC) {
        this.flush();
      }

      // Bắn event để UI có thể cập nhật thời gian nếu muốn
      eventBus.emit(EVENTS.STUDY_TIME_TICK, {
        totalSeconds: storage.getStudyTime() + this.clock.peekSeconds()
      });
    }, TICK_MS);
  }

  flush() {
    const seconds = this.clock.drain();
    if (seconds > 0) storage.addStudyTime(seconds);
  }

  reset() {
    this.clock.reset();
  }
}

export const studyTimer = new StudyTimer();
