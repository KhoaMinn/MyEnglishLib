// ==========================================================================
// MYENGLISHLIB - SYNC MERGE (PURE)
// Các hàm thuần để chuẩn hoá / so sánh / gộp snapshot tiến trình học.
// Không import, không DOM, không localStorage, không mutate input.
// Chạy được trên Node thuần (dùng cho test).
// ==========================================================================

/** Các key được đồng bộ. Key khác (vd. `updatedAt` của Firestore) bị bỏ. */
export const SNAPSHOT_KEYS = Object.freeze([
  'learned', 'favorites', 'streak', 'lastDate', 'dailyGoal', 'todayLearned',
  'studyTime', 'completedTests', 'wordProgress', 'stages', 'attempts'
]);

/**
 * Key của document `users/{uid}/data/progress` trên Firestore — PHẢI khớp `hasOnly([...])`
 * trong firestore.rules (tests/firestore-rules.test.js kiểm tra).
 */
export const PROGRESS_DOC_KEYS = Object.freeze([...SNAPSHOT_KEYS, 'updatedAt']);

/** Dựng document tiến trình ghi lên Firestore: đúng bộ key SNAPSHOT_KEYS + updatedAt. */
export function buildProgressDoc(snapshot, now = Date.now()) {
  const data = {};
  for (const key of SNAPSHOT_KEYS) data[key] = snapshot[key];
  data.updatedAt = now;
  return data;
}

/** Số lượt làm bài tối đa được giữ lại (mới nhất trước). */
export const MAX_ATTEMPTS = 50;

const DEFAULT_DAILY_GOAL = 10;

/** Field chuẩn của một bản ghi wordProgress (xem emptyRecord trong progress/word-progress.js). */
const RECORD_FIELDS = [
  'status', 'box', 'dueAt', 'correctCount', 'wrongCount', 'consecutiveCorrect',
  'lastReviewedAt', 'lastWrongAt', 'firstLearnedAt', 'resolvedManually'
];

const BADGES = [
  { learned: 250, tests: 30, name: 'Bậc Thầy Cambridge' },
  { learned: 150, tests: 15, name: 'Chiến Binh Bứt Phá' },
  { learned: 50, tests: 5, name: 'Học Viên Tích Cực' }
];
const DEFAULT_BADGE = 'Tân Binh Khởi Động';

const STUDY_TIME_BUCKET_SECONDS = 300; // 5 phút

// ---- Helpers nội bộ ----

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function hasOwn(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

/** Số nguyên >= min, ngược lại trả fallback. */
function toCount(v, fallback = 0, min = 0) {
  const n = Number(v);
  if (v === null || v === '' || typeof v === 'boolean' || !Number.isFinite(n) || n < min) return fallback;
  return Math.floor(n);
}

/** Số hoặc null (cho các mốc thời gian ms). */
function toNumOrNull(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Danh sách id: ép Number, bỏ NaN/0/không hữu hạn, khử trùng lặp, giữ thứ tự gặp đầu tiên. */
function normalizeIds(v) {
  if (!Array.isArray(v)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of v) {
    if (raw === null || typeof raw === 'boolean') continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n === 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function unionIds(a, b) {
  return normalizeIds([...normalizeIds(a), ...normalizeIds(b)]);
}

/** Copy sâu cho dữ liệu kiểu JSON (để output không chia sẻ tham chiếu với input). */
function clone(v) {
  if (Array.isArray(v)) return v.map(clone);
  if (isObj(v)) {
    const out = {};
    for (const k of Object.keys(v)) out[k] = clone(v[k]);
    return out;
  }
  return v;
}

/** dailyGoal hợp lệ của snapshot thô, hoặc undefined. */
function rawDailyGoal(s) {
  if (!isObj(s)) return undefined;
  const g = toCount(s.dailyGoal, null, 1); // null: tránh default param khi truyền undefined
  return g === null ? undefined : g;
}

/** Date.parse an toàn: '' hoặc không hợp lệ → 0. */
function dateValue(str) {
  if (typeof str !== 'string' || !str) return 0;
  const t = Date.parse(str);
  return Number.isFinite(t) ? t : 0;
}

function defaultStages() {
  return { '1': { unlocked: true, completed: false, bestScore: 0, attempts: 0 } };
}

/** Chuỗi JSON với key đã sắp xếp — dùng để so sánh sâu không phụ thuộc thứ tự key. */
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (isObj(v)) {
    return '{' + Object.keys(v).sort()
      .filter(k => v[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + canonical(v[k]))
      .join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}

// ---- Exports ----

/**
 * Chuẩn hoá snapshot bất kỳ (null, thiếu key, key thừa) thành snapshot đầy đủ.
 * Không bao giờ throw. Bỏ key ngoài SNAPSHOT_KEYS.
 * @param {any} s
 * @returns {object} snapshot mới, không chia sẻ tham chiếu với `s`
 */
export function normalizeSnapshot(s) {
  const src = isObj(s) ? s : {};

  const wordProgress = {};
  if (isObj(src.wordProgress)) {
    for (const id of Object.keys(src.wordProgress)) {
      const rec = src.wordProgress[id];
      if (isObj(rec)) wordProgress[id] = clone(rec);
    }
  }

  let stages = {};
  if (isObj(src.stages)) {
    for (const id of Object.keys(src.stages)) {
      const st = src.stages[id];
      if (isObj(st)) stages[id] = clone(st);
    }
  }
  if (Object.keys(stages).length === 0) stages = defaultStages();

  const attempts = Array.isArray(src.attempts)
    ? src.attempts.filter(isObj).map(clone)
    : [];

  return {
    learned: normalizeIds(src.learned),
    favorites: normalizeIds(src.favorites),
    streak: toCount(src.streak, 1, 1),
    lastDate: typeof src.lastDate === 'string' ? src.lastDate : '',
    dailyGoal: rawDailyGoal(src) ?? DEFAULT_DAILY_GOAL,
    todayLearned: normalizeIds(src.todayLearned),
    studyTime: toCount(src.studyTime, 0, 0),
    completedTests: toCount(src.completedTests, 0, 0),
    wordProgress,
    stages,
    attempts
  };
}

/**
 * So sánh hai snapshot sau khi chuẩn hoá. learned/favorites/todayLearned so như tập hợp,
 * attempts so theo danh sách id (theo thứ tự), phần còn lại so sâu không phụ thuộc thứ tự key.
 * @returns {boolean}
 */
export function sameSnapshot(a, b) {
  const key = (s) => {
    const n = normalizeSnapshot(s);
    const sortIds = (ids) => [...ids].sort((x, y) => x - y);
    return canonical({
      ...n,
      learned: sortIds(n.learned),
      favorites: sortIds(n.favorites),
      todayLearned: sortIds(n.todayLearned),
      attempts: n.attempts.map(att => (att.id == null ? null : String(att.id)))
    });
  };
  return key(a) === key(b);
}

/**
 * Gộp wordProgress theo từng id. Bản ghi có lastReviewedAt lớn hơn thắng nguyên bản ghi
 * (hoà hoặc cùng null → `a`), để status/box/dueAt/consecutiveCorrect nhất quán với nhau.
 * Sau đó: correctCount/wrongCount/lastWrongAt = max, firstLearnedAt = min khác null,
 * resolvedManually = OR. Id chỉ có ở một bên được copy nguyên.
 * @returns {object} wordProgress mới
 */
export function mergeWordProgress(a, b) {
  const wa = isObj(a) ? a : {};
  const wb = isObj(b) ? b : {};
  const out = {};
  const ids = new Set([...Object.keys(wa), ...Object.keys(wb)]);

  for (const id of ids) {
    const ra = isObj(wa[id]) ? wa[id] : null;
    const rb = isObj(wb[id]) ? wb[id] : null;
    if (!ra && !rb) continue;
    if (!ra || !rb) {
      out[id] = clone(ra || rb);
      continue;
    }

    const ta = toNumOrNull(ra.lastReviewedAt);
    const tb = toNumOrNull(rb.lastReviewedAt);
    const bWins = tb !== null && (ta === null || tb > ta);
    const winner = bWins ? rb : ra;

    const wrongA = toNumOrNull(ra.lastWrongAt);
    const wrongB = toNumOrNull(rb.lastWrongAt);
    const firstA = toNumOrNull(ra.firstLearnedAt);
    const firstB = toNumOrNull(rb.firstLearnedAt);

    // Field lạ (không thuộc bản ghi chuẩn — do client khác/bản mới ghi) của bên thua không bị mất;
    // field chuẩn luôn lấy từ bên thắng để status/box/dueAt nhất quán.
    const loser = bWins ? ra : rb;
    const loserExtras = {};
    for (const k of Object.keys(loser)) if (!RECORD_FIELDS.includes(k)) loserExtras[k] = clone(loser[k]);

    out[id] = {
      ...loserExtras,
      ...clone(winner),
      correctCount: Math.max(toCount(ra.correctCount), toCount(rb.correctCount)),
      wrongCount: Math.max(toCount(ra.wrongCount), toCount(rb.wrongCount)),
      lastWrongAt: wrongA === null ? wrongB : (wrongB === null ? wrongA : Math.max(wrongA, wrongB)),
      firstLearnedAt: firstA === null ? firstB : (firstB === null ? firstA : Math.min(firstA, firstB)),
      resolvedManually: Boolean(ra.resolvedManually || rb.resolvedManually)
    };
  }
  return out;
}

/**
 * Gộp tiến độ chặng theo từng stageId: các field khác được spread (b rồi a, nên a ưu tiên),
 * unlocked/completed = OR, bestScore = max, attempts = tổng (sumAttempts) hoặc max,
 * lastAttemptAt = max, completedAt = sớm nhất khác null (bỏ key nếu không bên nào có).
 * @param {object} a
 * @param {object} b
 * @param {{ sumAttempts?: boolean }} [opts]
 * @returns {object} stages mới
 */
export function mergeStages(a, b, { sumAttempts = false } = {}) {
  const sa = isObj(a) ? a : {};
  const sb = isObj(b) ? b : {};
  const out = {};
  const ids = new Set([...Object.keys(sa), ...Object.keys(sb)]);

  for (const id of ids) {
    const da = isObj(sa[id]) ? sa[id] : null;
    const db = isObj(sb[id]) ? sb[id] : null;
    if (!da && !db) continue;
    const xa = da || {};
    const xb = db || {};

    const merged = { ...clone(xb), ...clone(xa) };
    delete merged.lastAttemptAt;
    delete merged.completedAt;

    merged.unlocked = Boolean(xa.unlocked || xb.unlocked);
    merged.completed = Boolean(xa.completed || xb.completed);
    merged.bestScore = Math.max(Number(xa.bestScore) || 0, Number(xb.bestScore) || 0);
    const attA = toCount(xa.attempts);
    const attB = toCount(xb.attempts);
    merged.attempts = sumAttempts ? attA + attB : Math.max(attA, attB);

    const lastA = toNumOrNull(xa.lastAttemptAt);
    const lastB = toNumOrNull(xb.lastAttemptAt);
    if (lastA !== null || lastB !== null) {
      merged.lastAttemptAt = lastA === null ? lastB : (lastB === null ? lastA : Math.max(lastA, lastB));
    }

    const doneA = toNumOrNull(xa.completedAt);
    const doneB = toNumOrNull(xb.completedAt);
    if (doneA !== null || doneB !== null) {
      merged.completedAt = doneA === null ? doneB : (doneB === null ? doneA : Math.min(doneA, doneB));
    }

    out[id] = merged;
  }
  return out;
}

/**
 * Hợp các lượt làm bài theo `id` (bỏ entry không có id; trùng id → giữ bản của `a`),
 * sắp xếp theo timestamp giảm dần, cắt còn MAX_ATTEMPTS.
 * @returns {Array<object>} mảng mới
 */
export function mergeAttempts(a, b) {
  const map = new Map();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const att of list) {
      if (!isObj(att) || att.id === null || att.id === undefined || att.id === '') continue;
      const key = String(att.id);
      if (!map.has(key)) map.set(key, att);
    }
  }
  const ts = (att) => toNumOrNull(att.timestamp) ?? 0;
  return Array.from(map.values())
    .sort((x, y) => ts(y) - ts(x)) // sort ổn định → hoà timestamp giữ thứ tự a trước b
    .slice(0, MAX_ATTEMPTS)
    .map(clone);
}

/**
 * Chọn streak/lastDate/todayLearned từ bên có lastDate mới hơn;
 * cùng ngày → streak max, todayLearned hợp, lastDate của `x`.
 */
function mergeDayState(x, y) {
  const dx = dateValue(x.lastDate);
  const dy = dateValue(y.lastDate);
  if (dx > dy) return { streak: x.streak, lastDate: x.lastDate, todayLearned: [...x.todayLearned] };
  if (dy > dx) return { streak: y.streak, lastDate: y.lastDate, todayLearned: [...y.todayLearned] };
  return {
    streak: Math.max(x.streak, y.streak),
    lastDate: x.lastDate || y.lastDate,
    todayLearned: unionIds(x.todayLearned, y.todayLearned)
  };
}

/**
 * Gộp khi CÙNG một tài khoản: bản local (copy của cloud + chỉnh sửa chưa đồng bộ)
 * với cloud (có thể có chỉnh sửa từ thiết bị khác).
 * - learned: hợp. favorites: lấy local — local giữ ý định mới nhất của user
 *   (bỏ yêu thích ở local phải được tôn trọng, không bị cloud "hồi sinh").
 * - dailyGoal: local ?? cloud ?? 10. studyTime/completedTests: max.
 * - streak/lastDate/todayLearned: bên có lastDate mới hơn thắng cả ba; cùng ngày → streak max, todayLearned hợp.
 * - wordProgress/stages (attempts max)/attempts: gộp bằng các hàm tương ứng.
 * @returns {object} snapshot đầy đủ mới
 */
export function mergeSameUser(local, cloud) {
  const l = normalizeSnapshot(local);
  const c = normalizeSnapshot(cloud);
  return normalizeSnapshot({
    learned: unionIds(l.learned, c.learned),
    favorites: l.favorites,
    ...mergeDayState(l, c),
    dailyGoal: rawDailyGoal(local) ?? rawDailyGoal(cloud) ?? DEFAULT_DAILY_GOAL,
    studyTime: Math.max(l.studyTime, c.studyTime),
    completedTests: Math.max(l.completedTests, c.completedTests),
    wordProgress: mergeWordProgress(l.wordProgress, c.wordProgress),
    stages: mergeStages(l.stages, c.stages),
    attempts: mergeAttempts(l.attempts, c.attempts)
  });
}

/**
 * Gộp tiến độ khách (làm khi chưa đăng nhập, lịch sử độc lập) vào tài khoản.
 * - learned/favorites: hợp. todayLearned: của bên có lastDate mới hơn (cùng ngày → hợp).
 * - dailyGoal: guest ?? cloud ?? 10.
 * - studyTime/completedTests: CỘNG. streak: max. lastDate: ngày mới hơn (hoà → guest).
 * - wordProgress: mergeWordProgress(guest, cloud). stages: mergeStages(cloud, guest, cộng attempts).
 * @returns {object} snapshot đầy đủ mới
 */
export function mergeGuestIntoCloud(guest, cloud) {
  const g = normalizeSnapshot(guest);
  const c = normalizeSnapshot(cloud);
  return normalizeSnapshot({
    learned: unionIds(c.learned, g.learned),
    favorites: unionIds(c.favorites, g.favorites),
    streak: Math.max(g.streak, c.streak),
    lastDate: dateValue(c.lastDate) > dateValue(g.lastDate) ? c.lastDate : (g.lastDate || c.lastDate),
    dailyGoal: rawDailyGoal(guest) ?? rawDailyGoal(cloud) ?? DEFAULT_DAILY_GOAL,
    // "Hôm nay" chỉ có nghĩa với ngày mới hơn: khác ngày thì lấy danh sách của bên mới hơn
    todayLearned: mergeDayState(g, c).todayLearned,
    studyTime: g.studyTime + c.studyTime,
    completedTests: g.completedTests + c.completedTests,
    wordProgress: mergeWordProgress(g.wordProgress, c.wordProgress),
    stages: mergeStages(c.stages, g.stages, { sumAttempts: true }),
    attempts: mergeAttempts(g.attempts, c.attempts)
  });
}

/**
 * Số liệu công khai cho bảng xếp hạng.
 * learnedCount = |learned ∪ {id trong wordProgress có status khác 'new'}|
 * (khớp storage.getLearnedWords()).
 * @returns {{ learnedCount: number, studyTimeSeconds: number, completedTests: number, streak: number, badge: string }}
 */
export function leaderboardStats(snapshot) {
  const s = normalizeSnapshot(snapshot);
  const set = new Set(s.learned);
  for (const [idStr, rec] of Object.entries(s.wordProgress)) {
    if (rec && rec.status && rec.status !== 'new') {
      const n = Number(idStr);
      if (Number.isFinite(n) && n !== 0) set.add(n);
    }
  }
  const learnedCount = set.size;
  const completedTests = s.completedTests;
  const tier = BADGES.find(t => learnedCount >= t.learned || completedTests >= t.tests);
  return {
    learnedCount,
    studyTimeSeconds: s.studyTime,
    completedTests,
    streak: s.streak,
    badge: tier ? tier.name : DEFAULT_BADGE
  };
}

/**
 * Khoá thay đổi của bảng xếp hạng: đổi khi learnedCount/completedTests/streak/badge đổi
 * hoặc studyTimeSeconds sang bucket 5 phút khác. Dùng để tránh ghi leaderboard mỗi 15 giây.
 * @returns {string}
 */
export function leaderboardKey(stats) {
  const st = isObj(stats) ? stats : {};
  const bucket = Math.floor(toCount(st.studyTimeSeconds) / STUDY_TIME_BUCKET_SECONDS);
  return [
    toCount(st.learnedCount),
    toCount(st.completedTests),
    toCount(st.streak),
    typeof st.badge === 'string' ? st.badge : '',
    bucket
  ].join('|');
}
