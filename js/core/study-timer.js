// ==========================================================================
// MYENGLISHLIB - SMART ACTIVE STUDY TIMER
// Tự động đếm thời gian học tập thực tế của người dùng
// Tự dừng khi ẩn tab (Page Visibility) hoặc không thao tác quá 60s (Anti-AFK)
// ==========================================================================

import { storage } from './storage.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';

const IDLE_TIMEOUT_MS = 60 * 1000; // 60 giây không tương tác -> xem như AFK
const FLUSH_INTERVAL_SEC = 15;     // Lưu vào storage mỗi 15 giây

class StudyTimer {
  constructor() {
    this.isActive = true;
    this.isTabVisible = !document.hidden;
    this.lastActivityTime = Date.now();
    this.bufferedSeconds = 0;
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
    const onUserActive = () => {
      this.lastActivityTime = Date.now();
      this.isActive = true;
    };

    ['mousemove', 'keydown', 'touchstart', 'scroll', 'click'].forEach(evt => {
      window.addEventListener(evt, onUserActive, { passive: true });
    });
  }

  bindVisibilityListeners() {
    document.addEventListener('visibilitychange', () => {
      this.isTabVisible = !document.hidden;
      if (this.isTabVisible) {
        this.lastActivityTime = Date.now();
      } else {
        // Tab bị ẩn -> flush ngay số giây đã tích lũy
        this.flush();
      }
    });
  }

  bindUnloadListener() {
    window.addEventListener('beforeunload', () => {
      this.flush();
    });
  }

  startHeartbeat() {
    if (this.timerId) clearInterval(this.timerId);

    this.timerId = setInterval(() => {
      const now = Date.now();
      const isNotIdle = (now - this.lastActivityTime) < IDLE_TIMEOUT_MS;

      // Chỉ đếm giây khi tab đang mở VÀ người dùng có tương tác gần đây
      if (this.isTabVisible && isNotIdle) {
        this.bufferedSeconds += 1;

        if (this.bufferedSeconds >= FLUSH_INTERVAL_SEC) {
          this.flush();
        }

        // Bắn event để UI có thể cập nhật thời gian nếu muốn
        eventBus.emit(EVENTS.STUDY_TIME_TICK, {
          totalSeconds: storage.getStudyTime() + this.bufferedSeconds
        });
      }
    }, 1000);
  }

  flush() {
    if (this.bufferedSeconds > 0) {
      storage.addStudyTime(this.bufferedSeconds);
      this.bufferedSeconds = 0;
    }
  }

  reset() {
    this.bufferedSeconds = 0;
    this.lastActivityTime = Date.now();
  }

  getCurrentSessionSeconds() {
    return this.bufferedSeconds;
  }
}

export const studyTimer = new StudyTimer();
