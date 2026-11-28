// ==========================================================================
// MYENGLISHLIB - STUDY CLOCK
// Bộ cộng dồn thời gian học dựa trên timestamp (không đếm số tick).
// Thuần logic: không DOM, không storage, chạy được trong Node — `now` được truyền vào.
// ==========================================================================

/**
 * @param {object}   [opts]
 * @param {() => number} [opts.now]  Nguồn thời gian (ms). Mặc định Date.now.
 * @param {number} [opts.idleMs]     Quá khoảng này không thao tác -> AFK, ngừng đếm.
 * @param {number} [opts.maxGapMs]   Khoảng cách giữa 2 tick lớn hơn (máy ngủ / main thread
 *                                   bị treo) chỉ được tính tối đa bằng giá trị này.
 */
export function createStudyClock({ now = Date.now, idleMs = 60000, maxGapMs = 5000 } = {}) {
  let lastTick = null;        // mốc tick trước; null = chưa có (tick đầu không cộng gì)
  let lastActivity = now();
  let pendingMs = 0;

  return {
    /**
     * Gọi định kỳ. Cộng thời gian trôi qua kể từ tick trước nếu tab đang hiện + có focus
     * và lần thao tác cuối chưa quá idleMs. Trả về số ms vừa được cộng.
     * @param {{ visible: boolean, focused: boolean }} state
     */
    tick({ visible, focused }) {
      const t = now();
      const prev = lastTick;
      lastTick = t;
      if (prev === null || !visible || !focused) return 0;

      let counted = Math.min(Math.max(0, t - prev), maxGapMs);
      // Không đếm phần thời gian sau khi đã hết hạn AFK (lastActivity + idleMs).
      counted = Math.min(counted, Math.max(0, lastActivity + idleMs - prev));
      pendingMs += counted;
      return counted;
    },

    /** Ghi nhận người dùng vừa thao tác. */
    activity() {
      lastActivity = now();
    },

    /** Số giây nguyên đang chờ (không lấy ra). */
    peekSeconds() {
      return Math.floor(pendingMs / 1000);
    },

    /** Lấy ra số giây nguyên đã tích lũy; phần lẻ (<1s) giữ lại cho lần sau. */
    drain() {
      const seconds = Math.floor(pendingMs / 1000);
      pendingMs -= seconds * 1000;
      return seconds;
    },

    /** Bỏ hết phần đã tích lũy và coi như vừa thao tác (dùng khi đăng xuất). */
    reset() {
      pendingMs = 0;
      lastTick = null;
      lastActivity = now();
    }
  };
}
