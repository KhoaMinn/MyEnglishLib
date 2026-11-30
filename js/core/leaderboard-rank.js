// ==========================================================================
// MYENGLISHLIB - LEADERBOARD RANK (PURE)
// Hàm thuần cho bảng xếp hạng cộng đồng: so sánh/xếp hạng, trạng thái online,
// throttle, và dựng payload ghi lên Firestore.
// Không import, không DOM, không Firebase. Chạy được trên Node thuần (dùng cho test).
// ==========================================================================

/** Giới hạn giá trị — PHẢI khớp block `leaderboard/{userId}` trong firestore.rules. */
export const LEADERBOARD_LIMITS = Object.freeze({
  learnedCount: 1835,           // tổng số từ vựng: 880 (vocabulary_cambridge_a1_a2.json) + 955 (vocabulary_a2_advance.json) — cập nhật cùng dữ liệu
  studyTimeSeconds: 31536000,   // 365 ngày
  completedTests: 100000,
  streak: 3650,
  badgeLength: 40,
  displayNameLength: 100,
  photoURLLength: 1000
});

/** Dưới ngưỡng này (ms) kể từ lần hoạt động cuối thì coi là đang online. */
export const ONLINE_WINDOW_MS = 5 * 60 * 1000;

/** Mốc thời gian lớn hơn now + ngưỡng này bị coi là không hợp lệ (đồng hồ sai / giả mạo). */
export const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

// ---- Xếp hạng ----

/**
 * So sánh hai hàng bảng xếp hạng: learnedCount giảm dần, rồi studyTimeSeconds giảm dần,
 * rồi displayName tăng dần, cuối cùng theo id (để thứ tự ổn định).
 * KHÔNG dùng updatedAt: nó bị ghi lại mỗi lần sync nên người học tích cực luôn thua khi hoà.
 */
export function compareEntries(a, b) {
  const la = Number(a.learnedCount) || 0;
  const lb = Number(b.learnedCount) || 0;
  if (la !== lb) return lb - la;
  const sa = Number(a.studyTimeSeconds) || 0;
  const sb = Number(b.studyTimeSeconds) || 0;
  if (sa !== sb) return sb - sa;
  const byName = String(a.displayName || '').localeCompare(String(b.displayName || ''), 'vi');
  if (byName !== 0) return byName;
  const ia = String(a.id ?? '');
  const ib = String(b.id ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/** Bản sao đã sắp xếp (không mutate input). */
export function sortEntries(list) {
  return [...list].sort(compareEntries);
}

/** Hạng (bắt đầu từ 1) của hàng có `id` trong danh sách; null nếu không có. */
export function rankOf(list, id) {
  const idx = sortEntries(list).findIndex(u => u.id === id);
  return idx === -1 ? null : idx + 1;
}

/** Hạng từ kết quả đếm "bao nhiêu người có learnedCount lớn hơn tôi". Null nếu không hợp lệ. */
export function rankFromGreaterCount(count) {
  const n = Number(count);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) + 1 : null;
}

// ---- Trạng thái hoạt động ----

/** number | Firestore Timestamp (toMillis) | Date | chuỗi ngày -> ms; không đọc được -> null. */
export function toMillis(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v.toMillis === 'function') n = v.toMillis();
  else n = new Date(v).getTime();
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Mốc hoạt động cuối đáng tin: lastActive nếu hợp lệ (không ở tương lai quá now + 5 phút),
 * nếu không thì updatedAt nếu hợp lệ, nếu không thì null.
 */
export function resolveActivityTime(user, now = Date.now()) {
  const limit = now + FUTURE_TOLERANCE_MS;
  for (const raw of [user.lastActive, user.updatedAt]) {
    const ms = toMillis(raw);
    if (ms !== null && ms <= limit) return ms;
  }
  return null;
}

/** Đang online khi có mốc hợp lệ trong vòng ONLINE_WINDOW_MS. Mốc không hợp lệ -> false. */
export function isOnline(user, now = Date.now()) {
  const ts = resolveActivityTime(user, now);
  return ts !== null && now - ts < ONLINE_WINDOW_MS;
}

/** Số phút kể từ lần hoạt động cuối (>= 0), hoặc null nếu không có mốc hợp lệ. */
export function minutesSinceActive(user, now = Date.now()) {
  const ts = resolveActivityTime(user, now);
  return ts === null ? null : Math.floor(Math.max(0, now - ts) / 60000);
}

/** Số hàng bảng hiển thị (bục top 3 + danh sách đến hạng này). */
export const LEADERBOARD_TOP = 20;

/** Hạng `rank` có nằm trong phần bảng đang hiển thị không (để quyết định có hiện hàng "của bạn" riêng). */
export function isRankVisible(rank, top = LEADERBOARD_TOP) {
  return Number.isInteger(rank) && rank >= 1 && rank <= top;
}

/**
 * Trạng thái hiển thị dưới tên: { isOnline, text }. Một nguồn duy nhất cho mọi chỗ hiện người dùng.
 * Chính mình: khách -> "Chưa đăng nhập", đã đăng nhập -> "Đang hoạt động".
 */
export function activityStatus(user, now = Date.now()) {
  if (user.isCurrentUser) {
    return user.isGuest
      ? { isOnline: false, text: 'Chưa đăng nhập' }
      : { isOnline: true, text: 'Đang hoạt động' };
  }
  if (isOnline(user, now)) return { isOnline: true, text: 'Đang hoạt động' };
  const mins = minutesSinceActive(user, now);
  if (mins === null) return { isOnline: false, text: 'Gần đây' };
  if (mins < 60) return { isOnline: false, text: `${mins} phút trước` };
  const hours = Math.floor(mins / 60);
  if (hours < 24) return { isOnline: false, text: `${hours} giờ trước` };
  return { isOnline: false, text: `${Math.floor(hours / 24)} ngày trước` };
}

// ---- Throttle ----

/**
 * Throttle có gọi đầu (leading) và gọi cuối (trailing): tối đa một lần chạy mỗi `waitMs`;
 * lời gọi dồn trong khoảng chờ được gộp thành đúng một lần chạy ở cuối khoảng.
 * `deps` (cho test): { now, setTimer, clearTimer }.
 */
export function createThrottle(fn, waitMs, deps = {}) {
  const now = deps.now || Date.now;
  const setTimer = deps.setTimer || ((f, ms) => setTimeout(f, ms));
  const clearTimer = deps.clearTimer || (id => clearTimeout(id));
  let lastRun = -Infinity;
  let timer = null;

  function run() {
    timer = null;
    lastRun = now();
    fn();
  }

  return {
    call() {
      if (timer !== null) return;
      const wait = waitMs - (now() - lastRun);
      if (wait <= 0) run();
      else timer = setTimer(run, wait);
    },
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
    }
  };
}

// ---- Payload ghi lên Firestore ----

function clampInt(v, max) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

/**
 * Dựng document `leaderboard/{uid}` đúng với firestore.rules:
 * đúng bộ key, số nguyên không âm trong giới hạn, photoURL rỗng hoặc https://.
 */
export function buildLeaderboardPayload(user, stats, now = Date.now()) {
  const L = LEADERBOARD_LIMITS;
  const name = String(user.displayName || '').trim() || 'Học viên';
  const photo = typeof user.photoURL === 'string' ? user.photoURL : '';
  return {
    uid: user.uid,
    displayName: name.slice(0, L.displayNameLength),
    photoURL: photo.startsWith('https://') && photo.length <= L.photoURLLength ? photo : '',
    learnedCount: clampInt(stats.learnedCount, L.learnedCount),
    studyTimeSeconds: clampInt(stats.studyTimeSeconds, L.studyTimeSeconds),
    completedTests: clampInt(stats.completedTests, L.completedTests),
    streak: clampInt(stats.streak, L.streak),
    badge: String(stats.badge || '').slice(0, L.badgeLength),
    updatedAt: now,
    lastActive: now
  };
}
