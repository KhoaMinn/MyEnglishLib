// Tương thích dữ liệu CŨ: người dùng thật đã có (1) users/{uid}/data/progress và leaderboard/{uid}
// do code cũ ghi, (2) localStorage do code cũ ghi. Sau khi deploy bản mới:
//   - không được mất / ghi đè / bị luật từ chối dữ liệu đó (trừ chỗ file này ghi rõ là "KNOWN").
// Hợp đồng dữ liệu cũ (dựng lại, vì bản Phase 1 trước refactor chưa từng commit — xem
// docs/ke-hoach-cai-thien.md và chú thích trong js/core/progress/word-progress.js):
//   progress doc = đúng 11 key: learned, favorites, streak, lastDate, dailyGoal, todayLearned,
//                  studyTime, completedTests, wordProgress, stages, attempts (không có updatedAt);
//   leaderboard doc = uid, displayName, photoURL, learnedCount, studyTimeSeconds, completedTests,
//                  streak, badge, updatedAt, lastActive.
//
// Chỉ dùng module thuần + localStorage giả trong bộ nhớ; Firebase CDN được stub bằng loader hook.
// Bộ chấm luật dùng chung với tests/firestore-rules.test.js (tests/helpers/rules-eval.js).
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SNAPSHOT_KEYS, MAX_ATTEMPTS, buildProgressDoc, normalizeSnapshot, sameSnapshot,
  mergeSameUser, mergeGuestIntoCloud, mergeWordProgress, leaderboardStats
} from '../js/core/sync/merge.js';
import { createSyncEngine } from '../js/core/sync/engine.js';
import { createWordProgress, emptyRecord } from '../js/core/progress/word-progress.js';
import { DAY_MS, RESOLVE_STREAK } from '../js/core/progress/policy.js';
import { LEADERBOARD_LIMITS, buildLeaderboardPayload } from '../js/core/leaderboard-rank.js';
import { createPracticeSession, restorePracticeSession } from '../js/core/session/practice-session.js';
import { writeCondition, violatedClauses } from './helpers/rules-eval.js';
import { installBrowserStubs } from './helpers/browser-stubs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8').split('\r\n').join('\n');   // working tree có thể là CRLF
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// storage.js + sync.js cần localStorage/window và import Firebase từ CDN → stub trước khi nạp.
register(new URL('./helpers/firebase-stub-loader.mjs', import.meta.url));
const { mem: LS, log: LS_LOG } = installBrowserStubs();
const storageMod = await import('../js/core/storage.js');
const syncMod = await import('../js/core/sync.js');
const { STORAGE_KEYS, ACTIVE_UID_KEY, GUEST_FLAG_KEY, hasGuestProgress, storage } = storageMod;
const { SYNC_META_KEY, getLocalSnapshot, applySnapshotToLocal } = syncMod;

// ---------------------------------------------------------------------------
// Dữ liệu mẫu theo hợp đồng cũ
// ---------------------------------------------------------------------------

const NOW = 1_800_000_000_000;               // "bây giờ" cố định cho luật và payload
const T0 = NOW - 20 * DAY_MS;
const TODAY = new Date().toDateString();
const dayStr = (daysAgo) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); return d.toDateString(); };
const USER = { uid: 'u1', displayName: 'Khoa', photoURL: 'https://lh3.googleusercontent.com/a/abc=s96-c' };

/** LCG tất định. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** Bản ghi wordProgress đúng 10 field như code cũ ghi. */
function oldRecord(rnd, { wrong = rnd() < 0.2, base = T0 } = {}) {
  const status = ['learning', 'review', 'mastered'][Math.floor(rnd() * 3)];
  const box = status === 'learning' ? 1 : status === 'review' ? 2 + Math.floor(rnd() * 2) : 4 + Math.floor(rnd() * 2);
  const last = base + Math.floor(rnd() * 15 * DAY_MS);
  return {
    status,
    box,
    dueAt: rnd() < 0.1 ? null : last + [1, 1, 3, 7, 14, 30][box] * DAY_MS,
    correctCount: 1 + Math.floor(rnd() * 8),
    wrongCount: wrong ? 1 + Math.floor(rnd() * 3) : 0,
    consecutiveCorrect: Math.floor(rnd() * 5),
    lastReviewedAt: last,
    lastWrongAt: wrong ? last - 1000 : null,
    firstLearnedAt: base - Math.floor(rnd() * 5 * DAY_MS),
    resolvedManually: false
  };
}

/** Document tiến trình CŨ: đúng 11 key, không updatedAt. */
function oldProgressDoc({ seed = 1, ids = range(1, 60), streak = 12, lastDate = dayStr(1),
  studyTime = 7300, completedTests = 9, favorites = [3, 7, 11], dailyGoal = 20, attempts = 8 } = {}) {
  const rnd = rng(seed);
  const wordProgress = {};
  for (const id of ids) wordProgress[id] = oldRecord(rnd);
  const stages = {
    '1': { unlocked: true, completed: true, bestScore: 90, attempts: 3, lastAttemptAt: T0 + DAY_MS },
    '2': { unlocked: true, completed: true, bestScore: 85, attempts: 2, lastAttemptAt: T0 + 2 * DAY_MS },
    '3': { unlocked: true, completed: false, bestScore: 55, attempts: 1, lastAttemptAt: T0 + 3 * DAY_MS }
  };
  const atts = Array.from({ length: attempts }, (_, i) => ({
    id: `att_${T0 + i * 1000}_${(i * 7919).toString(36).slice(0, 5)}`,
    timestamp: T0 + (attempts - i) * 60000,
    type: i % 3 === 0 ? 'checkpoint' : 'quiz',
    score: 5 + i, total: 10, percentage: (5 + i) * 10,
    ...(i % 3 === 0 ? { stage: 1 + (i % 3), passed: true } : { mode: 'mixed' })
  }));
  return {
    learned: [...ids], favorites: [...favorites], streak, lastDate, dailyGoal,
    todayLearned: ids.slice(0, 4), studyTime, completedTests, wordProgress, stages, attempts: atts
  };
}

function range(a, b) { return Array.from({ length: b - a + 1 }, (_, i) => a + i); }

/** Document bảng xếp hạng CŨ: đúng 10 key. */
function oldLeaderboardDoc(over = {}) {
  return {
    uid: 'u1', displayName: 'Khoa', photoURL: 'https://lh3.googleusercontent.com/a/abc=s96-c',
    learnedCount: 59, studyTimeSeconds: 7300, completedTests: 9, streak: 12,
    badge: 'Học Viên Tích Cực', updatedAt: NOW - 3600_000, lastActive: NOW - 3600_000, ...over
  };
}

/** Ghi localStorage đúng như code cũ (JSON cho mảng/đối tượng, chuỗi số cho số). */
function seedOldLocalStorage(doc, extra = {}) {
  LS.clear();
  const put = (k, v) => LS.set(k, v);
  if (doc.learned !== undefined) put(STORAGE_KEYS.LEARNED, JSON.stringify(doc.learned));
  if (doc.favorites !== undefined) put(STORAGE_KEYS.FAVORITES, JSON.stringify(doc.favorites));
  if (doc.streak !== undefined) put(STORAGE_KEYS.STREAK, String(doc.streak));
  if (doc.lastDate) put(STORAGE_KEYS.LAST_DATE, doc.lastDate);
  if (doc.dailyGoal !== undefined) put(STORAGE_KEYS.DAILY_GOAL, String(doc.dailyGoal));
  if (doc.todayLearned !== undefined) put(STORAGE_KEYS.TODAY_LEARNED, JSON.stringify(doc.todayLearned));
  if (doc.studyTime !== undefined) put(STORAGE_KEYS.STUDY_TIME, String(doc.studyTime));
  if (doc.completedTests !== undefined) put(STORAGE_KEYS.COMPLETED_TESTS, String(doc.completedTests));
  if (doc.wordProgress !== undefined) put(STORAGE_KEYS.WORD_PROGRESS, JSON.stringify(doc.wordProgress));
  if (doc.stages !== undefined) put(STORAGE_KEYS.STAGES, JSON.stringify(doc.stages));
  if (doc.attempts !== undefined) put(STORAGE_KEYS.ATTEMPTS, JSON.stringify(doc.attempts));
  for (const [k, v] of Object.entries(extra)) put(k, typeof v === 'string' ? v : JSON.stringify(v));
  storage.getLearnedWords(); // nạp cache từ LS mới
  syncMod.getLocalSnapshot();
  storageMod.invalidateProgressCache();
}

// ---------------------------------------------------------------------------
// Firestore giả (port) có chấm luật thật + store localStorage thật của sync.js
// ---------------------------------------------------------------------------

const PROGRESS_COND = writeCondition('/users/{userId}/data/{document}');
const LB_COND = writeCondition('/leaderboard/{userId}');
const progressViolations = (data, uid = 'u1', auth = { uid }) =>
  violatedClauses(PROGRESS_COND, { data, auth, userId: uid, now: NOW });
const leaderboardViolations = (data, uid = 'u1', now = NOW) =>
  violatedClauses(LB_COND, { data, auth: { uid }, userId: uid, now });

function hasUndefined(v) {
  if (v === undefined) return true;
  if (Array.isArray(v)) return v.some(hasUndefined);
  if (v && typeof v === 'object') return Object.values(v).some(hasUndefined);
  return false;
}

/** Firestore setDoc (không merge) cho progress; setDoc({merge:true}) cho leaderboard — cả hai qua luật. */
function createCloud({ progress = null, leaderboard = null } = {}) {
  const cloud = {
    progress: clone(progress),
    leaderboard: clone(leaderboard),
    saves: [],
    rejectedProgress: [],
    rejectedLeaderboard: [],
    loadError: null
  };
  cloud.port = {
    async load() {
      if (cloud.loadError) throw cloud.loadError;
      return cloud.progress ? clone(cloud.progress) : null;
    },
    async save(uid, snapshot) {
      const data = buildProgressDoc(snapshot, NOW);
      assert.equal(hasUndefined(data), false, 'Firestore từ chối giá trị undefined');
      const bad = progressViolations(data, uid);
      if (bad.length) { cloud.rejectedProgress.push(bad); throw new Error('permission-denied (progress)'); }
      cloud.progress = clone(data);
      cloud.saves.push(clone(data));
    },
    async saveLeaderboard(user, stats) {
      const payload = buildLeaderboardPayload(user, stats, NOW);
      const merged = { ...(cloud.leaderboard || {}), ...payload }; // setDoc(..., { merge: true })
      const bad = leaderboardViolations(merged, user.uid);
      if (bad.length) { cloud.rejectedLeaderboard.push(bad); throw new Error('permission-denied (leaderboard)'); }
      cloud.leaderboard = merged;
    }
  };
  return cloud;
}

/** Store của engine = đúng các hàm thật của sync.js/storage.js trên localStorage giả. */
const realStore = {
  getSnapshot: getLocalSnapshot,
  applySnapshot: applySnapshotToLocal,
  hasGuestProgress: (s) => hasGuestProgress(s),
  // Bản sao readMeta/writeMeta trong js/core/sync.js (không export được).
  readMeta() {
    const raw = LS.get(SYNC_META_KEY);
    if (raw) { const m = JSON.parse(raw); if (m && typeof m === 'object') return m; }
    return { uid: LS.get(ACTIVE_UID_KEY) || null, dirty: false };
  },
  writeMeta(meta) {
    LS.set(SYNC_META_KEY, JSON.stringify(meta));
    if (meta.uid) LS.set(ACTIVE_UID_KEY, meta.uid);
  }
};

function makeEngine(cloud) {
  const warnings = [];
  const engine = createSyncEngine({
    port: cloud.port,
    store: realStore,
    now: () => NOW,
    setTimer: () => 0,          // không timer nào chạy: mọi thứ diễn ra trong await start()
    clearTimer: () => {},
    logger: { warn: (...a) => warnings.push(a.join(' ')) }
  });
  engine.warnings = warnings;
  return engine;
}

/** Chạy một ca đăng nhập; trả về trạng thái sau cùng. */
async function login({ cloudDoc, leaderboard = null, meta, local, extraLS = {}, guest = false }) {
  seedOldLocalStorage(local ?? {}, extraLS);
  if (meta !== undefined) LS.set(SYNC_META_KEY, JSON.stringify(meta));
  if (guest) LS.set(GUEST_FLAG_KEY, 'true');
  const cloud = createCloud({ progress: cloudDoc, leaderboard });
  const engine = makeEngine(cloud);
  const mark = LS_LOG.length;
  const result = await engine.start(USER);
  return { cloud, engine, result, writes: LS_LOG.slice(mark), local: getLocalSnapshot() };
}

// ---------------------------------------------------------------------------
// Kiểm tra "không mất dữ liệu"
// ---------------------------------------------------------------------------

const COUNTERS = ['correctCount', 'wrongCount'];

/**
 * `before` (snapshot thô của MỘT bên) không được mất gì trong `after`.
 *  opts.favorites=false: bỏ kiểm tra favorites (mergeSameUser ưu tiên local — xem test riêng).
 *  opts.supersededWords: id mà bên kia thắng theo lastReviewedAt (field SRS có thể đổi, counter vẫn không giảm).
 *  opts.streak: 'ge' (mặc định) | 'skip'.
 */
function assertNoLoss(before, after, label, opts = {}) {
  const p = normalizeSnapshot(before);
  const n = normalizeSnapshot(after);
  const superseded = new Set((opts.supersededWords || []).map(String));

  for (const id of p.learned) assert.ok(n.learned.includes(id), `${label}: mất learned ${id}`);
  if (opts.favorites !== false) {
    for (const id of p.favorites) assert.ok(n.favorites.includes(id), `${label}: mất favorite ${id}`);
  }
  for (const [id, rec] of Object.entries(p.wordProgress)) {
    const out = n.wordProgress[id];
    assert.ok(out, `${label}: mất bản ghi wordProgress ${id}`);
    for (const k of Object.keys(rec)) assert.ok(k in out, `${label}: bản ghi ${id} mất field "${k}"`);
    for (const k of COUNTERS) assert.ok((out[k] || 0) >= (rec[k] || 0), `${label}: ${id}.${k} giảm`);
    if (rec.firstLearnedAt != null) {
      assert.ok(out.firstLearnedAt != null && out.firstLearnedAt <= rec.firstLearnedAt, `${label}: ${id}.firstLearnedAt mất/lùi`);
    }
    if (rec.lastWrongAt != null) assert.ok((out.lastWrongAt ?? -1) >= rec.lastWrongAt, `${label}: ${id}.lastWrongAt lùi`);
    assert.ok((out.lastReviewedAt ?? -1) >= (rec.lastReviewedAt ?? -1), `${label}: ${id}.lastReviewedAt lùi`);
    if (rec.resolvedManually) assert.equal(out.resolvedManually, true, `${label}: ${id}.resolvedManually mất`);
    if (!superseded.has(id)) {
      for (const k of Object.keys(rec)) {
        if (COUNTERS.includes(k) || ['firstLearnedAt', 'lastWrongAt', 'resolvedManually'].includes(k)) continue;   // đã kiểm tra đơn điệu ở trên
        if (opts.supersededWords && out.lastReviewedAt !== rec.lastReviewedAt) continue;
        assert.deepEqual(out[k], rec[k], `${label}: ${id}.${k} đổi`);
      }
    }
  }
  for (const [id, st] of Object.entries(p.stages)) {
    const out = n.stages[id];
    assert.ok(out, `${label}: mất chặng ${id}`);
    for (const k of Object.keys(st)) assert.ok(k in out, `${label}: chặng ${id} mất field "${k}"`);
    if (st.completed) assert.equal(out.completed, true, `${label}: chặng ${id} completed bị hạ`);
    if (st.unlocked) assert.equal(out.unlocked, true, `${label}: chặng ${id} unlocked bị hạ`);
    assert.ok(out.bestScore >= (st.bestScore || 0), `${label}: chặng ${id} bestScore giảm`);
    assert.ok(out.attempts >= (st.attempts || 0), `${label}: chặng ${id} attempts giảm`);
    if (st.lastAttemptAt != null) assert.ok(out.lastAttemptAt >= st.lastAttemptAt, `${label}: chặng ${id} lastAttemptAt lùi`);
  }
  assert.ok(n.studyTime >= p.studyTime, `${label}: studyTime giảm ${p.studyTime} -> ${n.studyTime}`);
  assert.ok(n.completedTests >= p.completedTests, `${label}: completedTests giảm`);
  if (opts.streak !== 'skip') assert.ok(n.streak >= p.streak, `${label}: streak giảm ${p.streak} -> ${n.streak}`);
  const keep = [...p.attempts].sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_ATTEMPTS).filter(a => a.id);
  const ids = new Set(n.attempts.map(a => a.id));
  for (const a of keep) {
    if (n.attempts.length < MAX_ATTEMPTS || a.timestamp >= n.attempts.at(-1).timestamp) {
      assert.ok(ids.has(a.id), `${label}: mất attempt ${a.id}`);
    }
  }
}

/** Document đã lưu phải đúng bộ key và qua luật; phần còn lại là snapshot của máy. */
function assertSavedDocValid(cloud, localAfter, label) {
  assert.deepEqual(cloud.rejectedProgress, [], `${label}: luật từ chối document tiến trình`);
  assert.deepEqual(cloud.rejectedLeaderboard, [], `${label}: luật từ chối leaderboard`);
  for (const doc of cloud.saves) {
    assert.deepEqual(Object.keys(doc).sort(), [...SNAPSHOT_KEYS, 'updatedAt'].sort(), `${label}: sai bộ key`);
    assert.deepEqual(progressViolations(doc), [], `${label}: luật từ chối`);
    assert.equal(hasUndefined(doc), false);
  }
  if (cloud.saves.length) {
    assert.ok(sameSnapshot(cloud.progress, localAfter), `${label}: cloud sau khi lưu khác máy`);
  }
}

const PROGRESS_KEY_SET = new Set(Object.values(STORAGE_KEYS));
const progressWrites = (writes) => writes.filter(w => PROGRESS_KEY_SET.has(w.key) || w.key === GUEST_FLAG_KEY);

// ===========================================================================
// 1. SYNC ENGINE với document cloud kiểu cũ
// ===========================================================================

describe('1. sync engine + document cloud cũ', () => {
  test('hợp đồng: doc cũ mẫu đúng 11 key và được luật CHẤP NHẬN (nếu ghi lại nguyên văn + updatedAt)', () => {
    const doc = oldProgressDoc();
    assert.deepEqual(Object.keys(doc).sort(), [...SNAPSHOT_KEYS].sort());
    assert.deepEqual(progressViolations({ ...doc, updatedAt: NOW }), []);
    assert.deepEqual(progressViolations(doc), []);
  });

  test('cùng uid, KHÔNG dirty (ca phổ biến sau deploy): cloud không bị ghi lại, localStorage không bị đụng', async () => {
    const cloudDoc = oldProgressDoc();
    const r = await login({
      cloudDoc, leaderboard: oldLeaderboardDoc(), local: cloudDoc,
      extraLS: { [ACTIVE_UID_KEY]: 'u1' }       // code cũ có key này, chưa có SYNC_META_KEY
    });
    assert.equal(r.result.status, 'synced');
    assert.equal(r.cloud.saves.length, 0, 'document tiến trình bị ghi lại dù không có gì đổi');
    assert.deepEqual(r.cloud.progress, cloudDoc, 'document cloud cũ phải còn nguyên (không có updatedAt thêm)');
    assert.deepEqual(progressWrites(r.writes), [], 'engine ghi đè key tiến độ ở localStorage dù local == cloud');
    assertNoLoss(cloudDoc, r.local, 'cùng uid sạch');
    assert.ok(sameSnapshot(r.local, cloudDoc));
    // "Đã học" trên giao diện = learnedCount trên leaderboard
    assert.equal(storage.getLearnedWords().length, leaderboardStats(r.local).learnedCount);
    assert.deepEqual(r.cloud.rejectedLeaderboard, []);
    assert.equal(r.cloud.leaderboard.learnedCount, 60);
  });

  test('cùng uid, KHÔNG dirty, cloud mới hơn local (máy khác học thêm): local nhận đủ dữ liệu cloud', async () => {
    const localDoc = oldProgressDoc({ seed: 1, ids: range(1, 40) });
    const cloudDoc = oldProgressDoc({ seed: 2, ids: range(1, 70), studyTime: 9000, completedTests: 12, attempts: 12 });
    const r = await login({ cloudDoc, local: localDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.equal(r.cloud.saves.length, 0);
    assertNoLoss(cloudDoc, r.local, 'cloud -> local');
    assert.ok(sameSnapshot(r.local, cloudDoc));
  });

  test('cùng uid, DIRTY: local học thêm + cloud có dữ liệu từ máy khác → hợp nhất, không bên nào mất', async () => {
    const cloudDoc = oldProgressDoc({ seed: 2, ids: range(1, 50), studyTime: 5000, completedTests: 6, streak: 12, lastDate: TODAY });
    const localDoc = oldProgressDoc({ seed: 3, ids: [...range(20, 80)], studyTime: 8000, completedTests: 8, streak: 12, lastDate: TODAY });
    // hai bên cùng một từ với thời điểm xem khác nhau
    localDoc.wordProgress['25'].lastReviewedAt = NOW;
    cloudDoc.wordProgress['26'].lastReviewedAt = NOW + 1000;
    localDoc.stages['3'] = { unlocked: true, completed: true, bestScore: 82, attempts: 4, lastAttemptAt: NOW };
    cloudDoc.stages['4'] = { unlocked: true, completed: false, bestScore: 30, attempts: 1, lastAttemptAt: T0 };
    const r = await login({
      cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true }, leaderboard: oldLeaderboardDoc()
    });
    assert.equal(r.result.status, 'synced');
    assert.equal(r.cloud.saves.length, 1);
    const sw = ['25', '26'];
    assertNoLoss(cloudDoc, r.local, 'dirty: cloud', { supersededWords: sw });
    assertNoLoss(localDoc, r.local, 'dirty: local', { supersededWords: sw, favorites: true });
    assertSavedDocValid(r.cloud, r.local, 'dirty');
    assert.equal(r.local.studyTime, 8000);
    assert.equal(r.local.stages['3'].completed, true);
    assert.equal(r.local.stages['4'].unlocked, true);
    assert.equal(storage.getLearnedWords().length, leaderboardStats(r.local).learnedCount);
  });

  test('cùng uid, DIRTY: favorites lấy từ local (ý định mới nhất) — favorite chỉ có ở cloud bị bỏ [KNOWN, đã ghi ở merge.js/ADR 0007]', async () => {
    const cloudDoc = oldProgressDoc({ favorites: [3, 7, 99], lastDate: TODAY });
    const localDoc = oldProgressDoc({ favorites: [3, 7], lastDate: TODAY });
    const r = await login({ cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true } });
    assert.deepEqual([...r.local.favorites].sort((a, b) => a - b), [3, 7]);
    assert.equal(r.local.favorites.includes(99), false);
  });

  test('guest có tiến độ đăng nhập vào tài khoản đã có doc cũ (máy mới): gộp một lần, không mất bên nào', async () => {
    const cloudDoc = oldProgressDoc({ seed: 2, ids: range(1, 50), studyTime: 5000, completedTests: 6, streak: 9, lastDate: dayStr(2) });
    const guestDoc = oldProgressDoc({ seed: 5, ids: range(40, 70), studyTime: 900, completedTests: 2, streak: 3, lastDate: TODAY });
    const r = await login({ cloudDoc, local: guestDoc, guest: true });
    assert.equal(r.result.status, 'synced');
    assertNoLoss(cloudDoc, r.local, 'guest: cloud', { supersededWords: Object.keys(guestDoc.wordProgress), favorites: true });
    assertNoLoss(guestDoc, r.local, 'guest: guest', { supersededWords: Object.keys(cloudDoc.wordProgress) });
    assert.equal(r.local.studyTime, 5900, 'studyTime guest được CỘNG vào tài khoản');
    assert.equal(r.local.completedTests, 8);
    assert.equal(r.local.streak, 9);
    assertSavedDocValid(r.cloud, r.local, 'guest');
    // Gộp đúng một lần: chạy lại với cùng cloud mới + meta đã ghi → không cộng lần hai
    const meta = JSON.parse(LS.get(SYNC_META_KEY));
    assert.equal(meta.uid, 'u1');
    assert.equal(meta.dirty, false);
    const cloud2 = createCloud({ progress: r.cloud.progress });
    const eng2 = makeEngine(cloud2);
    await eng2.start(USER);
    assert.equal(getLocalSnapshot().studyTime, 5900);
    assert.equal(cloud2.saves.length, 0);
  });

  test('máy từng đăng nhập bằng code cũ nhưng KHÔNG có myenglishlib_active_uid, local chỉ là bản sao cloud → không cộng dồn lần nữa (studyTime/completedTests giữ nguyên)', async () => {
    const cloudDoc = oldProgressDoc({ studyTime: 7300, completedTests: 9 });
    const r = await login({ cloudDoc, local: cloudDoc });   // không ACTIVE_UID, không meta, không guest flag
    assert.equal(r.local.studyTime, 7300);
    assert.equal(r.local.completedTests, 9);
    assertNoLoss(cloudDoc, r.local, 'bản sao cloud');
    assert.equal(r.local.learned.length, 60);
    assert.deepEqual(r.cloud.rejectedLeaderboard, []);
  });

  test('uid mới, cloud chưa có doc: local cũ (kể cả id dạng chuỗi) được lưu lên, qua luật', async () => {
    const localDoc = oldProgressDoc({ seed: 4, ids: range(1, 30) });
    localDoc.learned = localDoc.learned.map(String);            // id chuỗi
    localDoc.favorites = ['3', 7];
    const r = await login({ cloudDoc: null, local: localDoc, guest: true });
    assert.equal(r.cloud.saves.length, 1);
    assertNoLoss(localDoc, r.local, 'uid mới');
    assertSavedDocValid(r.cloud, r.local, 'uid mới');
    assert.deepEqual(r.cloud.progress.learned.slice(0, 3), [1, 2, 3], 'id chuỗi được ghi thành số (cùng giá trị)');
    assert.deepEqual([...r.cloud.progress.favorites].sort((a, b) => a - b), [3, 7]);
  });

  test('doc cloud thiếu key (người dùng trước Phase 1: không wordProgress/stages/attempts), local không dirty → không ghi, không mất learned', async () => {
    const full = oldProgressDoc({ ids: range(1, 25) });
    const { wordProgress: _w, stages: _s, attempts: _a, ...preDoc } = full;
    const r = await login({ cloudDoc: preDoc, local: preDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.equal(r.cloud.saves.length, 0, 'không có gì để ghi lên');
    assert.deepEqual(r.cloud.progress, preDoc, 'doc cloud giữ nguyên');
    assertNoLoss(preDoc, r.local, 'pre-Phase-1');
    assert.equal(r.local.learned.length, 25);
    assert.ok(r.local.stages['1'], 'stages mặc định được dựng ở local');
  });

  test('doc cloud thiếu key + local dirty có wordProgress đã di trú → hợp nhất, doc lưu đủ 11 key + updatedAt', async () => {
    const full = oldProgressDoc({ ids: range(1, 25), lastDate: TODAY });
    const { wordProgress: _w, stages: _s, attempts: _a, ...preDoc } = full;
    const r = await login({ cloudDoc: preDoc, local: full, meta: { uid: 'u1', dirty: true } });
    assert.equal(r.cloud.saves.length, 1);
    assertNoLoss(full, r.local, 'pre-Phase-1 dirty');
    assertNoLoss(preDoc, r.local, 'pre-Phase-1 dirty (cloud)');
    assertSavedDocValid(r.cloud, r.local, 'pre-Phase-1 dirty');
    assert.ok(Object.keys(r.cloud.progress.wordProgress).length >= 25);
  });

  test('id dạng chuỗi trong doc cloud (learned/favorites/todayLearned): giữ giá trị, đổi sang số; không ghi lại cloud', async () => {
    const cloudDoc = oldProgressDoc({ ids: range(1, 10), favorites: [2] });
    cloudDoc.learned = cloudDoc.learned.map(String);
    cloudDoc.favorites = ['2', '5'];
    cloudDoc.todayLearned = ['1', '2'];
    const r = await login({ cloudDoc, local: cloudDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.deepEqual([...r.local.learned].sort((a, b) => a - b), range(1, 10));
    assert.deepEqual([...r.local.favorites].sort((a, b) => a - b), [2, 5]);
    assert.deepEqual(r.local.todayLearned, [1, 2]);
    assert.equal(r.cloud.saves.length, 0, 'khác nhau chỉ về kiểu id thì không ghi lại cloud');
    assert.equal(storage.getLearnedWords().length, 10);
    assert.equal(storage.isWordLearned(3), true, 'isWordLearned(số) đúng cho id chuỗi cũ (code cũ includes() nghiêm ngặt sẽ trả false)');
  });

  test('mảng có trùng lặp: khử trùng lặp nhưng không mất id nào', async () => {
    const cloudDoc = oldProgressDoc({ ids: range(1, 8) });
    cloudDoc.learned = [1, 1, 2, 3, 3, 3, 4, 5, 6, 7, 8, 8];
    cloudDoc.favorites = [3, 3, 7];
    const r = await login({ cloudDoc, local: cloudDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.deepEqual([...r.local.learned].sort((a, b) => a - b), range(1, 8));
    assert.deepEqual([...r.local.favorites].sort((a, b) => a - b), [3, 7]);
  });

  test('wordProgress một phần (chỉ vài từ) + learned dài hơn: không từ nào mất "đã học"', async () => {
    const cloudDoc = oldProgressDoc({ ids: range(1, 40) });
    for (const id of range(10, 40)) delete cloudDoc.wordProgress[id];   // partial
    const r = await login({ cloudDoc, local: cloudDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assertNoLoss(cloudDoc, r.local, 'partial');
    assert.equal(storage.getLearnedWords().length, 40);
    assert.equal(leaderboardStats(r.local).learnedCount, 40);
  });

  test('attempts: giữ đến trần 50, mới nhất trước; hai bên cùng đầy → đúng 50 mới nhất', async () => {
    const cloudDoc = oldProgressDoc({ attempts: 50, lastDate: TODAY });
    const localDoc = oldProgressDoc({ attempts: 50, lastDate: TODAY, seed: 9 });
    localDoc.attempts = localDoc.attempts.map((a, i) => ({ ...a, id: 'att_local_' + i, timestamp: T0 + 10 * DAY_MS + i * 1000 }));
    const r = await login({ cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true } });
    assert.equal(r.local.attempts.length, MAX_ATTEMPTS);
    const expected = [...cloudDoc.attempts, ...localDoc.attempts].sort((a, b) => b.timestamp - a.timestamp).slice(0, 50).map(a => a.id);
    assert.deepEqual(r.local.attempts.map(a => a.id), expected);
    assertSavedDocValid(r.cloud, r.local, 'attempts');
  });

  test('attempts: doc cũ có ≤ 50 mục được giữ đủ khi gộp với local rỗng attempts', async () => {
    const cloudDoc = oldProgressDoc({ attempts: 30, lastDate: TODAY });
    const localDoc = oldProgressDoc({ attempts: 0, lastDate: TODAY });
    const r = await login({ cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true } });
    assert.equal(r.local.attempts.length, 30);
    assertNoLoss(cloudDoc, r.local, 'attempts ≤ 50');
  });

  test('stage không bao giờ lùi: completed/unlocked/bestScore/attempts hai chiều', async () => {
    const cloudDoc = oldProgressDoc({ lastDate: TODAY });
    const localDoc = oldProgressDoc({ lastDate: TODAY });
    cloudDoc.stages['3'] = { unlocked: true, completed: true, bestScore: 95, attempts: 5, lastAttemptAt: NOW };
    localDoc.stages['3'] = { unlocked: false, completed: false, bestScore: 40, attempts: 2, lastAttemptAt: T0 };
    localDoc.stages['1'] = { unlocked: true, completed: false, bestScore: 10, attempts: 1 };   // local lùi so với cloud
    const r = await login({ cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true } });
    assertNoLoss(cloudDoc, r.local, 'stage cloud');
    assertNoLoss(localDoc, r.local, 'stage local');
    assert.equal(r.local.stages['1'].completed, true);
    assert.equal(r.local.stages['1'].bestScore, 90);
    assert.equal(r.local.stages['3'].completed, true);
  });

  test('streak: không giảm khi cùng ngày; khác ngày thì theo bên có ngày mới hơn (lý do ngày)', async () => {
    // cùng ngày → max
    let r = await login({
      cloudDoc: oldProgressDoc({ streak: 30, lastDate: TODAY }),
      local: oldProgressDoc({ streak: 4, lastDate: TODAY }), meta: { uid: 'u1', dirty: true }
    });
    assert.equal(r.local.streak, 30);
    // cloud cũ hơn local: streak của local (đã tính theo ngày) thắng
    r = await login({
      cloudDoc: oldProgressDoc({ streak: 30, lastDate: dayStr(1) }),
      local: oldProgressDoc({ streak: 31, lastDate: TODAY }), meta: { uid: 'u1', dirty: true }
    });
    assert.equal(r.local.streak, 31);
    // guest: max
    r = await login({
      cloudDoc: oldProgressDoc({ streak: 30, lastDate: dayStr(1) }),
      local: oldProgressDoc({ streak: 2, lastDate: TODAY }), guest: true
    });
    assert.equal(r.local.streak, 30);
  });

  test('KNOWN: streak thấp hơn nhưng NGÀY MỚI HƠN thắng (máy cũ chưa biết hoạt động hôm qua ở máy khác → đặt lại về 1)', async () => {
    const r = await login({
      cloudDoc: oldProgressDoc({ streak: 21, lastDate: dayStr(1) }),
      local: oldProgressDoc({ streak: 1, lastDate: TODAY }), meta: { uid: 'u1', dirty: true }
    });
    assert.equal(r.local.streak, 1, 'đây là hành vi hiện tại; xem báo cáo (chỉ ảnh hưởng người dùng nhiều thiết bị)');
  });

  test('field lạ trong bản ghi wordProgress/stage sống sót qua gộp, kể cả khi bên có field lạ là bên THUA', async () => {
    const cloudDoc = oldProgressDoc({ lastDate: TODAY });
    const localDoc = oldProgressDoc({ lastDate: TODAY });
    // từ 5: cloud thắng (mới hơn) nhưng field lạ chỉ ở local
    cloudDoc.wordProgress['5'].lastReviewedAt = NOW;
    localDoc.wordProgress['5'].lastReviewedAt = T0;
    localDoc.wordProgress['5'].ease = 2.5;
    localDoc.wordProgress['5'].note = 'x';
    // từ 6: local thắng, field lạ chỉ ở cloud
    localDoc.wordProgress['6'].lastReviewedAt = NOW;
    cloudDoc.wordProgress['6'].lastReviewedAt = T0;
    cloudDoc.wordProgress['6'].tags = ['a', 'b'];
    // từ 7 chỉ field lạ ở cloud, không xung đột thắng thua rõ (cùng lastReviewedAt)
    cloudDoc.wordProgress['7'].extra = { deep: 1 };
    localDoc.wordProgress['7'].lastReviewedAt = cloudDoc.wordProgress['7'].lastReviewedAt;
    cloudDoc.stages['2'].mystery = 'keep';
    localDoc.stages['2'].other = 'keep too';
    const r = await login({ cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true } });
    const wp = r.local.wordProgress;
    assert.equal(wp['5'].ease, 2.5);
    assert.equal(wp['5'].note, 'x');
    assert.deepEqual(wp['6'].tags, ['a', 'b']);
    assert.deepEqual(wp['7'].extra, { deep: 1 });
    assert.equal(r.local.stages['2'].mystery, 'keep');
    assert.equal(r.local.stages['2'].other, 'keep too');
    assert.equal(r.cloud.progress.wordProgress['5'].ease, 2.5);
    assertNoLoss(cloudDoc, r.local, 'field lạ (cloud)', { supersededWords: ['5', '6'] });
    assertNoLoss(localDoc, r.local, 'field lạ (local)', { supersededWords: ['5', '6'] });
  });

  test('field lạ trong wordProgress qua đường "cloud thắng" (không dirty): applySnapshot ghi đủ vào localStorage', async () => {
    const cloudDoc = oldProgressDoc();
    cloudDoc.wordProgress['3'].ease = 2.5;
    const r = await login({ cloudDoc, local: oldProgressDoc({ seed: 11 }), extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.equal(JSON.parse(LS.get(STORAGE_KEYS.WORD_PROGRESS))['3'].ease, 2.5);
    assert.equal(r.cloud.saves.length, 0);
  });

  test('key cấp cao lạ trong doc cũ (vd. "xp") bị bỏ khi doc được ghi lại [KNOWN: cố ý, vì luật hasOnly]; doc ghi ra luôn qua luật', async () => {
    const cloudDoc = { ...oldProgressDoc({ lastDate: TODAY }), xp: 123 };
    const localDoc = oldProgressDoc({ lastDate: TODAY, studyTime: 9999 });
    const r = await login({ cloudDoc, local: localDoc, meta: { uid: 'u1', dirty: true } });
    assert.equal(r.cloud.saves.length, 1);
    assert.equal('xp' in r.cloud.progress, false);
    assertSavedDocValid(r.cloud, r.local, 'key lạ');
  });

  test('KNOWN RISK: lần chạy đầu bản mới không có myenglishlib_sync_meta → máy coi như "đã đồng bộ" (không dirty) → cloud thắng, tiến độ local CHƯA đẩy lên bị ghi đè', async () => {
    // Chỉ xảy ra nếu code cũ để lại thay đổi chưa đẩy lên cloud (offline, đóng tab trước khi lưu).
    const cloudDoc = oldProgressDoc({ seed: 2, ids: range(1, 30), studyTime: 5000, completedTests: 4 });
    const localDoc = oldProgressDoc({ seed: 2, ids: range(1, 50), studyTime: 6500, completedTests: 6 });
    const r = await login({ cloudDoc, local: localDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.equal(r.local.learned.length, 30, 'đây là hành vi hiện tại: 20 từ chỉ có ở local bị mất');
    assert.equal(r.local.studyTime, 5000);
    assert.equal(r.cloud.saves.length, 0);
    // Cách giảm thiểu (đề xuất, chưa áp dụng): coi lần chạy đầu không có meta là dirty:true — mergeSameUser không làm mất gì.
    const merged = mergeSameUser(localDoc, cloudDoc);
    assertNoLoss(localDoc, merged, 'đề xuất dirty:true (local)', { supersededWords: Object.keys(cloudDoc.wordProgress) });
    assertNoLoss(cloudDoc, merged, 'đề xuất dirty:true (cloud)', { supersededWords: Object.keys(localDoc.wordProgress) });
  });

  test('KNOWN (thấp): attempt không có id sống sót ở đường "cloud thắng" nhưng bị bỏ khi gộp (mergeAttempts khử trùng theo id)', async () => {
    const cloudDoc = oldProgressDoc({ attempts: 3, lastDate: TODAY });
    cloudDoc.attempts.push({ timestamp: T0, type: 'quiz', score: 1, total: 2, percentage: 50 });
    const clean = await login({ cloudDoc, local: cloudDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.equal(clean.local.attempts.length, 4);
    const merged = await login({ cloudDoc, local: oldProgressDoc({ attempts: 0, lastDate: TODAY }), meta: { uid: 'u1', dirty: true } });
    assert.equal(merged.local.attempts.length, 3);
  });

  test('đọc cloud lỗi (offline): không ghi gì lên cloud, không đổi localStorage tiến độ', async () => {
    seedOldLocalStorage(oldProgressDoc(), { [ACTIVE_UID_KEY]: 'u1' });
    const cloud = createCloud({ progress: oldProgressDoc({ seed: 2 }) });
    cloud.loadError = new Error('unavailable');
    const engine = makeEngine(cloud);
    const before = new Map(LS);
    const mark = LS_LOG.length;
    const result = await engine.start(USER);
    assert.equal(result.status, 'offline');
    assert.equal(cloud.saves.length, 0);
    assert.deepEqual(progressWrites(LS_LOG.slice(mark)), []);
    for (const k of PROGRESS_KEY_SET) assert.equal(LS.get(k), before.get(k), `${k} bị đổi khi offline`);
  });

  test('chạy start() hai lần liên tiếp: lần hai không đổi gì (idempotent)', async () => {
    const cloudDoc = oldProgressDoc({ lastDate: TODAY });
    const localDoc = oldProgressDoc({ seed: 6, ids: range(30, 90), lastDate: TODAY });
    const r1 = await login({ cloudDoc, local: localDoc, guest: true });
    const snap1 = clone(r1.local);
    const doc1 = clone(r1.cloud.progress);
    const cloud2 = createCloud({ progress: doc1, leaderboard: r1.cloud.leaderboard });
    await makeEngine(cloud2).start(USER);
    assert.deepEqual(getLocalSnapshot(), snap1);
    assert.equal(cloud2.saves.length, 0);
  });

  test('doc tiến trình đầy đủ nhất (880 từ, đủ field, 50 attempts, 10 chặng) < 1 MiB và < 40.000 index entry', () => {
    const rnd = rng(42);
    const wordProgress = {};
    for (const id of range(1, 880)) wordProgress[id] = { ...oldRecord(rnd), extra1: 'x'.repeat(10) };
    const stages = Object.fromEntries(range(1, 10).map(i => [String(i),
      { unlocked: true, completed: true, bestScore: 100, attempts: 9, lastAttemptAt: NOW, completedAt: NOW }]));
    const attempts = Array.from({ length: 50 }, (_, i) => ({ id: `att_${NOW}_${i}abcd`, timestamp: NOW - i, type: 'checkpoint', score: 20, total: 20, percentage: 100, stage: 1, passed: true, mode: 'mixed' }));
    const doc = buildProgressDoc(normalizeSnapshot({
      learned: range(1, 880), favorites: range(1, 880), streak: 365, lastDate: TODAY, dailyGoal: 50,
      todayLearned: range(1, 880), studyTime: 3_000_000, completedTests: 999, wordProgress, stages, attempts
    }), NOW);
    const bytes = Buffer.byteLength(JSON.stringify(doc));
    assert.ok(bytes < 1_000_000, `doc ${bytes} byte quá gần 1 MiB`);
    // Ước lượng index entry: mỗi field-path lá (map lồng) × 2 (tăng/giảm) + mỗi phần tử mảng × 1
    let leaves = 0;
    const walk = (v) => { if (Array.isArray(v)) return; if (v && typeof v === 'object') Object.values(v).forEach(walk); else leaves++; };
    for (const k of ['wordProgress', 'stages']) walk(doc[k]);
    const arrayEntries = doc.learned.length + doc.favorites.length + doc.todayLearned.length + doc.attempts.length * 10;
    const entries = leaves * 2 + arrayEntries + 2 * 8;
    assert.ok(entries < 40_000, `ước lượng ${entries} index entry gần giới hạn 40.000 của Firestore`);
  });
});

// ===========================================================================
// 2. WORD PROGRESS với dữ liệu kiểu cũ
// ===========================================================================

/** Định nghĩa "cũ" viết lại độc lập (từ GLOSSARY / word-progress.js / storage.getLearnedWords cũ). */
const oldDefs = {
  learned(list, map) {
    const out = new Set((Array.isArray(list) ? list : []).map(Number).filter(Number.isFinite));
    for (const [id, rec] of Object.entries(map || {})) {
      if (rec && rec.status && rec.status !== 'new') out.add(Number(id));
    }
    return out;
  },
  due(map, now) {
    const rows = [];
    for (const [id, rec] of Object.entries(map || {})) {
      if (!rec || !rec.status || rec.status === 'new') continue;
      let isDue = false;
      let overdue = 0;
      if (rec.dueAt) { isDue = rec.dueAt <= now; overdue = now - rec.dueAt; }
      else if (rec.lastReviewedAt) { isDue = now - rec.lastReviewedAt >= DAY_MS; overdue = now - rec.lastReviewedAt; }
      if (isDue) rows.push({ id: Number(id), overdue });
    }
    return rows.sort((a, b) => (b.overdue - a.overdue) || (a.id - b.id)).map(r => r.id);
  },
  mistakeActive(map) {
    return Object.entries(map || {})
      .filter(([, r]) => r && (r.wrongCount || 0) > 0 && (r.consecutiveCorrect || 0) < RESOLVE_STREAK)
      .map(([id]) => Number(id)).sort((a, b) => a - b);
  },
  mistakeAll(map) {
    return Object.entries(map || {}).filter(([, r]) => r && (r.wrongCount || 0) > 0).map(([id]) => Number(id)).sort((a, b) => a - b);
  }
};

function memAdapter({ map = {}, list = [] } = {}) {
  const state = { map: clone(map), list: clone(list), writesMap: 0, writesList: 0 };
  return {
    state,
    readProgress: () => clone(state.map),
    writeProgress: (m) => { state.map = clone(m); state.writesMap++; },
    readLearnedList: () => clone(state.list),
    writeLearnedList: (l) => { state.list = clone(l); state.writesList++; }
  };
}

describe('2. word progress + dữ liệu cũ', () => {
  const rnd = rng(7);
  const bigMap = {};
  for (const id of range(1, 880)) {
    if (rnd() < 0.7) bigMap[id] = oldRecord(rnd);
  }
  // biến thể cũ: bản ghi thiếu dueAt (chỉ có lastReviewedAt), bản ghi status 'new', bản ghi thiếu field
  bigMap['2'] = { ...bigMap['2'], dueAt: undefined }; delete bigMap['2'].dueAt;
  bigMap['4'] = { ...emptyRecord() };
  bigMap['6'] = { status: 'learning', box: 1, wrongCount: 2, consecutiveCorrect: 1 };
  const legacyList = range(1, 880).filter(() => rnd() < 0.5);

  test('learned/learnedIds/isLearned/filter giống định nghĩa cũ (danh sách legacy ∪ status khác new)', () => {
    const wp = createWordProgress({ adapter: memAdapter({ map: bigMap, list: legacyList }), now: () => NOW });
    const expected = oldDefs.learned(legacyList, bigMap);
    assert.deepEqual(new Set(wp.learnedIds()), expected);
    assert.equal(wp.learnedCount(), expected.size);
    for (let id = 1; id <= 880; id++) assert.equal(wp.isLearned(id), expected.has(id), `isLearned(${id})`);
    const words = range(1, 880).map(id => ({ id }));
    assert.deepEqual(wp.filterByStatus(words, 'learned').map(w => w.id), words.filter(w => expected.has(w.id)).map(w => w.id));
    assert.deepEqual(wp.filterByStatus(words, 'unlearned').map(w => w.id), words.filter(w => !expected.has(w.id)).map(w => w.id));
    assert.equal(leaderboardStats({ learned: legacyList, wordProgress: bigMap }).learnedCount, expected.size);
  });

  test('dueIds/due filter giống định nghĩa cũ, kể cả bản ghi thiếu dueAt (dùng lastReviewedAt + 1 ngày)', () => {
    const wp = createWordProgress({ adapter: memAdapter({ map: bigMap, list: legacyList }), now: () => NOW });
    const expected = oldDefs.due(bigMap, NOW);
    assert.deepEqual(wp.dueIds(), expected);
    const words = range(1, 880).map(id => ({ id }));
    assert.deepEqual(wp.filterByStatus(words, 'due').map(w => w.id), expected);
    assert.ok(expected.length > 0, 'fixture phải có từ đến hạn');
  });

  test('mistakes / mistakeIds / mistakeStats giống định nghĩa cũ (từ đã khắc phục vẫn nằm trong sổ)', () => {
    const wp = createWordProgress({ adapter: memAdapter({ map: bigMap, list: legacyList }), now: () => NOW });
    assert.deepEqual(wp.mistakeIds(), oldDefs.mistakeActive(bigMap));
    assert.deepEqual(wp.mistakes().map(m => m.id), oldDefs.mistakeAll(bigMap));
    const all = oldDefs.mistakeAll(bigMap).length;
    const active = oldDefs.mistakeActive(bigMap).length;
    assert.deepEqual(wp.mistakeStats(), { total: all, active, resolved: all - active });
    for (const m of wp.mistakes()) assert.equal(m.isResolved, (bigMap[m.id].consecutiveCorrect || 0) >= RESOLVE_STREAK);
  });

  test('chỉ có danh sách learned cũ (trước Phase 1, không wordProgress): vẫn "đã học", không có từ đến hạn/sai, không ghi gì khi chỉ đọc', () => {
    const ad = memAdapter({ map: {}, list: [5, 9, 12, '15', 5] });
    const wp = createWordProgress({ adapter: ad, now: () => NOW });
    assert.deepEqual(wp.learnedIds(), [5, 9, 12, 15]);
    assert.equal(wp.isLearned(15), true);
    assert.equal(wp.isLearned('9'), true);
    assert.equal(wp.isLearned(10), false);
    assert.deepEqual(wp.dueIds(), []);
    assert.deepEqual(wp.mistakes(), []);
    assert.equal(ad.state.writesMap + ad.state.writesList, 0, 'đọc không được ghi');
    // bản "Initial" (3fd641a) dùng list.includes(id) nghiêm ngặt → id chuỗi bị coi là chưa học; bản mới không còn bỏ sót
    assert.equal(['15'].includes(15), false);
  });

  test('legacy list + bản ghi chỉ trong list: record() không làm mất "đã học" và chỉ thêm id mới vào list', () => {
    const ad = memAdapter({ map: {}, list: [5, 9] });
    const wp = createWordProgress({ adapter: ad, now: () => NOW });
    wp.record(5, 'wrong');
    assert.equal(wp.isLearned(5), true);
    wp.record(20, 'view');
    assert.deepEqual(ad.state.list, [5, 9, 20], 'list cũ giữ nguyên thứ tự, chỉ nối thêm');
    wp.record(21, 'wrong');   // sai: có bản ghi → đã học, không cần nằm trong list cũ
    assert.equal(wp.isLearned(21), true);
    assert.deepEqual(ad.state.list, [5, 9, 20]);
  });

  test('record() không xoá/hạ field nó không sở hữu; bản ghi khác không bị đụng; field lạ sống sót', () => {
    const map = clone(bigMap);
    for (const id of ['10', '11', '12']) { map[id] = oldRecord(rng(Number(id))); map[id].ease = 2.5; map[id].tags = ['x']; map[id].nested = { a: 1 }; }
    const ad = memAdapter({ map, list: legacyList });
    let t = NOW;
    const wp = createWordProgress({ adapter: ad, now: () => t });
    for (const outcome of ['view', 'correct', 'wrong', 'correct', 'view']) {
      for (const id of [10, 11, 12]) {
        const before = clone(ad.state.map[id]);
        t += 1000;
        wp.record(id, outcome);
        const after = ad.state.map[id];
        for (const k of Object.keys(before)) assert.ok(k in after, `${outcome}: mất field ${k}`);
        assert.equal(after.ease, 2.5);
        assert.deepEqual(after.tags, ['x']);
        assert.deepEqual(after.nested, { a: 1 });
        assert.ok(after.correctCount >= before.correctCount);
        assert.ok(after.wrongCount >= before.wrongCount);
        if (before.firstLearnedAt) assert.equal(after.firstLearnedAt, before.firstLearnedAt, 'firstLearnedAt bị ghi đè');
        assert.ok(after.lastReviewedAt >= before.lastReviewedAt);
        if (outcome === 'view') {
          assert.equal(after.status, before.status, 'xem lại không được đổi trạng thái');
          assert.equal(after.box, before.box);
          assert.equal(after.dueAt, before.dueAt);
        }
      }
    }
    // bản ghi của từ khác không đổi
    for (const id of Object.keys(map)) {
      if (['10', '11', '12'].includes(id)) continue;
      assert.deepEqual(ad.state.map[id], map[id], `bản ghi ${id} bị đụng`);
    }
  });

  test('đọc-sửa-ghi qua adapter: ghi xong đọc lại bằng store mới vẫn đủ field lạ (round trip localStorage)', () => {
    const map = { 7: { ...oldRecord(rng(3)), ease: 1.3, note: 'giữ' } };
    const ad = memAdapter({ map, list: [7] });
    createWordProgress({ adapter: ad, now: () => NOW }).record(7, 'correct');
    const wp2 = createWordProgress({ adapter: ad, now: () => NOW });
    assert.equal(wp2.get(7).ease, 1.3);
    assert.equal(wp2.get(7).note, 'giữ');
    assert.equal(wp2.isLearned(7), true);
  });

  test('chấm sai không xoá "đã học" của từ cũ ở hộp cao; trả đúng sớm (học nhồi) không đổi hộp', () => {
    const rec = { ...oldRecord(rng(1)), status: 'mastered', box: 5, dueAt: NOW + 10 * DAY_MS, consecutiveCorrect: 6 };
    const wp = createWordProgress({ adapter: memAdapter({ map: { 3: rec }, list: [3] }), now: () => NOW });
    const r1 = wp.record(3, 'correct');
    assert.equal(r1.record.box, 5);
    assert.equal(r1.record.status, 'mastered');
    assert.equal(r1.record.dueAt, rec.dueAt);
    assert.equal(r1.newlyLearned, false);
    wp.record(3, 'wrong');
    assert.equal(wp.isLearned(3), true);
  });

  test('KNOWN: id rác trong localStorage (khoá không phải số nguyên dương) bị bỏ khi bản ghi kế tiếp ghi lại map', () => {
    const map = { 5: oldRecord(rng(2)), abc: oldRecord(rng(3)), '0': oldRecord(rng(4)), '-1': oldRecord(rng(5)), 'NaN': oldRecord(rng(6)) };
    const ad = memAdapter({ map, list: [5] });
    const wp = createWordProgress({ adapter: ad, now: () => NOW });
    assert.deepEqual(Object.keys(wp.all()), ['5']);
    wp.record(5, 'view');
    assert.deepEqual(Object.keys(ad.state.map), ['5']);
  });
});

// ===========================================================================
// 3. LEADERBOARD
// ===========================================================================

describe('3. leaderboard: payload mới + doc cũ + luật', () => {
  const merged = (oldDoc, payload) => ({ ...oldDoc, ...payload });   // setDoc(..., { merge: true })

  test('stats từ snapshot kiểu cũ → payload qua luật; hợp nhất lên doc cũ (merge:true) vẫn qua hasOnly và mọi mệnh đề', () => {
    for (const seed of [1, 2, 3]) {
      const doc = oldProgressDoc({ seed, ids: range(1, 10 + seed * 20) });
      const stats = leaderboardStats(doc);
      const payload = buildLeaderboardPayload(USER, stats, NOW);
      assert.deepEqual(leaderboardViolations(payload), [], 'payload');
      assert.deepEqual(leaderboardViolations(merged(oldLeaderboardDoc(), payload)), [], 'merge lên doc cũ');
      assert.equal(payload.learnedCount, stats.learnedCount, 'không bị kẹp ở giá trị thường');
      assert.equal(payload.streak, doc.streak);
      assert.equal(payload.studyTimeSeconds, doc.studyTime);
      assert.equal(payload.completedTests, doc.completedTests);
      assert.ok(['Tân Binh Khởi Động', 'Học Viên Tích Cực', 'Chiến Binh Bứt Phá', 'Bậc Thầy Cambridge'].includes(payload.badge));
    }
    assert.deepEqual(Object.keys(buildLeaderboardPayload(USER, leaderboardStats(oldProgressDoc()), NOW)).sort(),
      Object.keys(oldLeaderboardDoc()).sort(), 'payload mới có đúng 10 key như doc cũ');
  });

  test('badge: mọi tên huy hiệu ≤ 40 ký tự (kể cả dạng NFD)', () => {
    for (const learnedCount of [0, 50, 150, 250]) {
      const badge = leaderboardStats({ learned: range(1, Math.max(learnedCount, 1)), completedTests: 0 }).badge;
      assert.ok(badge.length <= 40);
      assert.ok(badge.normalize('NFD').length <= 40);
    }
  });

  /** Mỗi dòng: giá trị thật của người dùng cũ → payload mới đổi gì, luật có nhận không. */
  const cases = [
    { name: 'streak 5000 (> 3650)', user: USER, stats: { streak: 5000 }, altered: { streak: 3650 } },
    { name: 'learnedCount 1900 (> 1835: id ngoài 1..1835)', user: USER, stats: { learnedCount: 1900 }, altered: { learnedCount: 1835 } },
    { name: 'studyTime 40.000.000 s (> 1 năm)', user: USER, stats: { studyTimeSeconds: 40_000_000 }, altered: { studyTimeSeconds: 31_536_000 } },
    { name: 'studyTime 5.000.000 s (> trần luật cũ 999999, ≤ trần mới)', user: USER, stats: { studyTimeSeconds: 5_000_000 }, altered: {} },
    { name: 'completedTests 200000', user: USER, stats: { completedTests: 200000 }, altered: { completedTests: 100000 } },
    { name: 'completedTests/streak thập phân', user: USER, stats: { completedTests: 5.7, streak: 3.2 }, altered: { completedTests: 5, streak: 3 } },
    { name: 'giá trị âm', user: USER, stats: { learnedCount: -3, streak: -1 }, altered: { learnedCount: 0, streak: 0 } },
    { name: 'photoURL http://', user: { ...USER, photoURL: 'http://x.com/a.png' }, altered: { photoURL: '' } },
    { name: 'photoURL https dài 1500', user: { ...USER, photoURL: 'https://x.com/' + 'a'.repeat(1500) }, altered: { photoURL: '' } },
    { name: 'photoURL data: URI', user: { ...USER, photoURL: 'data:image/png;base64,AAAA' }, altered: { photoURL: '' } },
    { name: 'photoURL null (tài khoản không ảnh)', user: { ...USER, photoURL: null }, altered: { photoURL: '' } },
    { name: 'displayName 150 ký tự', user: { ...USER, displayName: 'N'.repeat(150) }, altered: { displayName: 'N'.repeat(100) } },
    { name: 'displayName rỗng/khoảng trắng', user: { ...USER, displayName: '   ' }, altered: { displayName: 'Học viên' } },
    { name: 'displayName có khoảng trắng đầu/cuối', user: { ...USER, displayName: '  An  ' }, altered: { displayName: 'An' } }
  ];
  for (const c of cases) {
    test(`giá trị thật: ${c.name} → được kẹp/đổi, luật vẫn nhận (không từ chối)`, () => {
      const base = { learnedCount: 59, studyTimeSeconds: 7300, completedTests: 9, streak: 12, badge: 'Học Viên Tích Cực' };
      const stats = { ...base, ...c.stats };
      const payload = buildLeaderboardPayload(c.user, stats, NOW);
      assert.deepEqual(leaderboardViolations(merged(oldLeaderboardDoc(), payload)), [], 'luật từ chối');
      for (const [k, v] of Object.entries(c.altered)) assert.equal(payload[k], v, `payload.${k}`);
      for (const k of Object.keys(c.stats || {})) {
        if (!(k in c.altered) && Number.isInteger(c.stats[k]) && c.stats[k] >= 0) assert.equal(payload[k], c.stats[k], `${k} không được đổi`);
      }
    });
  }

  test('REJECT (im lặng): doc leaderboard cũ có field ngoài 10 key (vd. "xp") → merge:true giữ field đó → hasOnly fail → mọi lần ghi bị từ chối', () => {
    const payload = buildLeaderboardPayload(USER, leaderboardStats(oldProgressDoc()), NOW);
    const bad = leaderboardViolations(merged(oldLeaderboardDoc({ xp: 10 }), payload));
    assert.ok(bad.length >= 1 && bad.some(c => c.includes('hasOnly')), `kỳ vọng hasOnly bị vi phạm, thực tế: ${bad}`);
    // Ghi KHÔNG merge (thay cả doc) thì qua: đây là cách khắc phục nếu tồn tại doc như vậy
    assert.deepEqual(leaderboardViolations(payload), []);
  });

  test('REJECT (im lặng): đồng hồ máy nhanh hơn server > 5 phút → lastActive vượt request.time + 5 phút; ≤ 5 phút thì nhận', () => {
    const ahead = (ms) => buildLeaderboardPayload(USER, { learnedCount: 1 }, NOW + ms);
    assert.deepEqual(leaderboardViolations(merged(oldLeaderboardDoc(), ahead(299_000))), []);
    const bad = leaderboardViolations(merged(oldLeaderboardDoc(), ahead(10 * 60_000)));
    assert.ok(bad.some(c => c.includes('lastActive')), String(bad));
  });

  test('doc cũ có updatedAt/lastActive kiểu khác (Timestamp/chuỗi) không cản trở: payload mới ghi đè bằng số', () => {
    const weird = oldLeaderboardDoc({ updatedAt: { seconds: 1, nanoseconds: 0 }, lastActive: '2026-01-01' });
    const payload = buildLeaderboardPayload(USER, { learnedCount: 5 }, NOW);
    assert.deepEqual(leaderboardViolations(merged(weird, payload)), []);
  });

  test('giá trị cũ trong doc (≤ trần luật cũ: learnedCount ≤ 1000, studyTime ≤ 999999) không bao giờ làm payload mới bị từ chối vì chính nó', () => {
    const old = oldLeaderboardDoc({ learnedCount: 1000, studyTimeSeconds: 999999 });
    const payload = buildLeaderboardPayload(USER, { learnedCount: 880, studyTimeSeconds: 999999, completedTests: 3, streak: 4, badge: 'x' }, NOW);
    assert.deepEqual(leaderboardViolations(merged(old, payload)), []);
    assert.equal(LEADERBOARD_LIMITS.learnedCount, 1835);
  });

  test('đường ghi thật: engine ghi leaderboard lên doc cũ (merge) mà không bị luật từ chối', async () => {
    const cloudDoc = oldProgressDoc({ streak: 5000, studyTime: 40_000_000 });
    const r = await login({ cloudDoc, local: cloudDoc, leaderboard: oldLeaderboardDoc(), extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.deepEqual(r.cloud.rejectedLeaderboard, []);
    assert.equal(r.cloud.leaderboard.streak, 3650);
    assert.equal(r.cloud.leaderboard.studyTimeSeconds, 31_536_000);
    // doc tiến trình của người đó không bị kẹp (kẹp chỉ áp cho leaderboard)
    assert.equal(r.local.streak, 5000);
    assert.equal(r.local.studyTime, 40_000_000);
  });
});

// ===========================================================================
// 4. PHIÊN LUYỆN TẬP LƯU DỞ KIỂU CŨ
// ===========================================================================

describe('4. phiên luyện tập dở dang kiểu cũ', () => {
  const spyRecorder = () => {
    const calls = [];
    const r = new Proxy({}, { get: (_, name) => (...args) => { calls.push([String(name), args]); } });
    return { recorder: r, calls };
  };

  const oldShapes = {
    'engineState cũ không có v (quiz)': { questions: [{ id: 1, word: 'cat', options: ['a', 'b'], answer: 0 }], currentIndex: 0, score: 0, answers: [] },
    'engineState cũ không có v (scramble)': { items: [{ id: 3, sentence: 'a b c' }], index: 1, correct: 1 },
    'v: 1 nhưng câu hỏi không có targetId': { v: 1, kind: 'quiz', questions: [{ id: 1, word: 'cat' }], index: 0, answers: [null], meta: {}, config: {}, result: null },
    'v: 1 answers kiểu chuỗi': { v: 1, kind: 'quiz', questions: [{ targetId: 1 }], index: 0, answers: ['a'], meta: {}, config: {}, result: null },
    'v: 1 index vượt': { v: 1, kind: 'quiz', questions: [{ targetId: 1 }], index: 5, answers: [null], meta: {}, config: {}, result: null },
    'v: 1 thiếu kind': { v: 1, questions: [{ targetId: 1 }], index: 0, answers: [null] },
    'version: 1 (khoá cũ của bọc ngoài)': { version: 1, engineState: { questions: [] } },
    'v là chuỗi': { v: '1', kind: 'quiz', questions: [], index: 0, answers: [] },
    chuỗi: 'oops', số: 7, null: null, mảng: [], undefined: undefined
  };
  for (const [name, state] of Object.entries(oldShapes)) {
    test(`restorePracticeSession(${name}) → null, không throw, recorder không bị gọi`, () => {
      const { recorder, calls } = spyRecorder();
      let out;
      assert.doesNotThrow(() => { out = restorePracticeSession(state, { recorder }); });
      assert.equal(out, null);
      assert.equal(calls.length, 0);
    });
  }

  test('state MỚI hợp lệ đã kết thúc: khôi phục + finish() lấy kết quả cache, KHÔNG ghi lại tiến độ/attempt', () => {
    const { recorder, calls } = spyRecorder();
    const s = createPracticeSession({
      kind: 'quiz', questions: [{ targetId: 1 }, { targetId: 2 }], recorder
    });
    s.answer?.(true);
    const state = s.getState();
    calls.length = 0;
    const r = restorePracticeSession(state, { recorder });
    assert.ok(r);
    assert.equal(calls.length, 0, 'restore không được ghi gì');
    const finished = restorePracticeSession({ ...state, result: { kind: 'quiz', score: 1, total: 2, percent: 50, wrong: [], isRetry: false, isCheckpoint: false, checkpoint: null }, index: 1, answers: [{ correct: true, payload: null }, { correct: false, payload: null }] }, { recorder });
    assert.ok(finished);
    finished.finish();
    assert.equal(calls.length, 0, 'finish() của state đã có kết quả không ghi lại');
  });

  test('mọi engine/trang: đường khôi phục từ state cũ chỉ xoá state (không gọi storage tiến độ) — kiểm tra nguồn', () => {
    // Engine: từ chối ngay đầu restore() khi `state.v !== <phiên bản hiện tại 2>` (state cũ không có v).
    for (const f of ['js/engines/quiz.js', 'js/engines/fill-blank.js', 'js/engines/scramble.js']) {
      const src = read(f);
      const m = src.match(/\n {2}restore\(state[\s\S]*?\n {2}\}\n/);
      assert.ok(m, `${f}: không thấy restore()`);
      const body = m[0];
      assert.match(body, /state\.v !== (STATE_VERSION|ENGINE_STATE_VERSION)/, `${f}: restore không kiểm tra phiên bản`);
      assert.equal(/recordWordInteraction|recordAttempt|incrementCompletedTests|finishStageCheckpoint|saveStageData|storage\./.test(body), false,
        `${f}: restore() chạm vào storage`);
      assert.match(src, /(STATE_VERSION|ENGINE_STATE_VERSION) = 2;/);
    }
    // Trang test: restore lỗi → clearActiveTest() + showSetupView() + toast; không đụng tiến độ.
    const tp = read('js/pages/test-page.js');
    const fn = tp.match(/tryRestoreActiveTest\(\) \{[\s\S]*?\n {2}\}\n/)[0];
    assert.match(fn, /catch \(err\) \{[\s\S]*clearActiveTest\(\)[\s\S]*showSetupView\(\)/);
    assert.equal(/recordWordInteraction|recordAttempt|incrementCompletedTests|finishStageCheckpoint|saveStageData|setItem/.test(fn), false);
    // Trang sổ từ sai: savedPractice.load() chỉ nhận v === 2, state cũ (version:1) bị xoá.
    const mp = read('js/pages/mistakes-page.js');
    assert.match(mp, /saved\.v === RUNNER_STATE_VERSION/);
    assert.match(mp, /RUNNER_STATE_VERSION = 2;/);
    // Flashcard: state version 1 vẫn là định dạng hiện hành, chỉ chứa chặng/chỉ số thẻ.
    const fc = read('js/pages/flashcard-page.js');
    assert.match(fc, /version: 1,\s*\n\s*lastStage: '1'/);
    assert.equal(/recordWordInteraction/.test(fc.match(/function getStoredFlashcardState[\s\S]*?\n\}\n/)[0]), false);
  });

  test('engine thật nạp được trong Node: restore(state cũ) → false, không throw, recorder không bị gọi', async () => {
    const { recorder, calls } = spyRecorder();
    const { QuizController } = await import('../js/engines/quiz.js');
    const { FillBlankEngine } = await import('../js/engines/fill-blank.js');
    const { ScrambleEngine } = await import('../js/engines/scramble.js');
    const wordsById = new Map([[1, { id: 1, word: 'cat' }]]);
    const progressBefore = JSON.stringify([...LS].filter(([k]) => PROGRESS_KEY_SET.has(k)));
    for (const Engine of [QuizController, FillBlankEngine, ScrambleEngine]) {
      const eng = new Engine({}, { recorder });
      for (const state of [null, undefined, {}, { version: 1, engineState: {} }, oldShapes['engineState cũ không có v (quiz)'], oldShapes['v: 1 nhưng câu hỏi không có targetId']]) {
        let ok;
        assert.doesNotThrow(() => { ok = eng.restore(state, { wordsById }); });
        assert.equal(ok, false);
      }
    }
    assert.equal(calls.length, 0);
    assert.equal(JSON.stringify([...LS].filter(([k]) => PROGRESS_KEY_SET.has(k))), progressBefore);
  });
});

// ===========================================================================
// 5. MỞ APP với localStorage cũ; resetToDefault chỉ ở đường đăng xuất
// ===========================================================================

function openApp(initialLS) {
  const out = execFileSync(process.execPath, [join(ROOT, 'tests/helpers/legacy-open-app.mjs'), JSON.stringify(initialLS)],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out);
}

/** localStorage thô do code cũ ghi (chuỗi). */
function rawOld(doc, extra = {}) {
  seedOldLocalStorage(doc);
  const raw = Object.fromEntries(LS);
  LS.clear();
  const extraRaw = Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return { ...raw, ...extraRaw };
}

describe('5. mở app với localStorage cũ + resetToDefault', () => {
  const META_KEYS = [SYNC_META_KEY, ACTIVE_UID_KEY];

  test('trạng thái đầy đủ, hôm nay đã mở: nạp storage.js + sync.js KHÔNG ghi/xoá bất kỳ khoá nào', () => {
    const initial = rawOld(oldProgressDoc({ lastDate: TODAY }), { [ACTIVE_UID_KEY]: 'u1', myenglishlib_user_cache: '{"uid":"u1"}' });
    const r = openApp(initial);
    assert.deepEqual(r.log, [], 'mở app đã ghi/xoá localStorage');
    assert.deepEqual(r.final, initial);
    assert.equal(r.reads.learnedCount, 60);
    assert.equal(r.reads.studyTime, 7300);
    assert.equal(r.reads.completedTests, 9);
    assert.equal(r.reads.streak, 12);
    assert.ok(r.reads.dueCount >= 0);
    assert.deepEqual(r.snapshot.learned, range(1, 60));
  });

  test('lần mở đầu của ngày mới (hôm qua): chỉ streak+1, lastDate và meta sync đổi; mọi dữ liệu tiến độ khác nguyên vẹn, không xoá khoá nào', () => {
    const initial = rawOld(oldProgressDoc({ lastDate: dayStr(1), streak: 12 }), { [ACTIVE_UID_KEY]: 'u1' });
    const r = openApp(initial);
    assert.deepEqual(r.log.filter(w => w.op !== 'set'), [], 'có xoá');
    const touched = new Set(r.log.map(w => w.key));
    for (const k of touched) {
      assert.ok([STORAGE_KEYS.STREAK, STORAGE_KEYS.LAST_DATE, ...META_KEYS].includes(k), `đã ghi khoá ngoài dự kiến: ${k}`);
    }
    assert.equal(r.final[STORAGE_KEYS.STREAK], '13');
    assert.equal(r.final[STORAGE_KEYS.LAST_DATE], TODAY);
    for (const k of Object.values(STORAGE_KEYS)) {
      if (k === STORAGE_KEYS.STREAK || k === STORAGE_KEYS.LAST_DATE) continue;
      assert.equal(r.final[k], initial[k], `${k} bị đổi`);
    }
    assert.equal(JSON.parse(r.final[SYNC_META_KEY]).dirty, true, 'thay đổi streak đánh dấu dirty để đồng bộ');
  });

  test('bỏ ≥ 2 ngày: streak đặt về 1 theo lý do ngày (hành vi cũ giữ nguyên); phần còn lại nguyên vẹn', () => {
    const initial = rawOld(oldProgressDoc({ lastDate: dayStr(5), streak: 12 }));
    const r = openApp(initial);
    assert.equal(r.final[STORAGE_KEYS.STREAK], '1');
    for (const k of Object.values(STORAGE_KEYS)) {
      if (k === STORAGE_KEYS.STREAK || k === STORAGE_KEYS.LAST_DATE) continue;
      assert.equal(r.final[k], initial[k], `${k} bị đổi`);
    }
  });

  test('trước Phase 1 (chỉ có danh sách learned): danh sách giữ nguyên; chỉ thêm wordProgress/stages/attempts mặc định; mỗi từ cũ có bản ghi', () => {
    const initial = { [STORAGE_KEYS.LEARNED]: '[3,5,8,"9"]', [STORAGE_KEYS.FAVORITES]: '[3]', [STORAGE_KEYS.LAST_DATE]: TODAY, [STORAGE_KEYS.STREAK]: '4' };
    const r = openApp(initial);
    assert.equal(r.final[STORAGE_KEYS.LEARNED], initial[STORAGE_KEYS.LEARNED]);
    assert.equal(r.final[STORAGE_KEYS.FAVORITES], initial[STORAGE_KEYS.FAVORITES]);
    assert.equal(r.final[STORAGE_KEYS.STREAK], '4');
    assert.deepEqual(r.log.filter(w => w.op !== 'set'), []);
    assert.deepEqual([...new Set(r.log.map(w => w.key))].sort(), [STORAGE_KEYS.ATTEMPTS, STORAGE_KEYS.STAGES, STORAGE_KEYS.WORD_PROGRESS].sort());
    const wpMap = JSON.parse(r.final[STORAGE_KEYS.WORD_PROGRESS]);
    assert.deepEqual(Object.keys(wpMap).sort(), ['3', '5', '8', '9']);
    assert.deepEqual([...r.reads.learned].sort((a, b) => a - b), [3, 5, 8, 9]);
    assert.deepEqual(r.reads.favorites, [3]);
    // bản ghi di trú ở hộp 1, học rồi → "đã học"; đến hạn sau 1 ngày (dueAt null + lastReviewedAt)
    for (const rec of Object.values(wpMap)) { assert.equal(rec.status, 'learning'); assert.equal(rec.box, 1); assert.equal(rec.dueAt, null); }
    assert.equal(r.reads.dueCount, 0);
  });

  test('wordProgress một phần: bản ghi có sẵn nguyên văn từng byte; chỉ thêm bản ghi cho từ còn thiếu', () => {
    const doc = oldProgressDoc({ ids: range(1, 20), lastDate: TODAY });
    const kept = clone(doc.wordProgress);
    for (const id of range(11, 20)) delete doc.wordProgress[id];
    const r = openApp(rawOld(doc));
    const after = JSON.parse(r.final[STORAGE_KEYS.WORD_PROGRESS]);
    for (const id of range(1, 10)) assert.deepEqual(after[id], kept[id], `bản ghi ${id} bị đổi`);
    assert.deepEqual(Object.keys(after).length, 20);
    assert.equal(r.final[STORAGE_KEYS.LEARNED], JSON.stringify(doc.learned));
  });

  test('khoá cũ mochi_*: được SAO sang khoá mới, bản gốc mochi_* KHÔNG bị xoá khi mở app', () => {
    const initial = {
      mochi_learned_words: '[1,2,3]', mochi_favorite_words: '[2]', mochi_daily_streak: '6', mochi_daily_goal: '15',
      [STORAGE_KEYS.LAST_DATE]: TODAY
    };
    const r = openApp(initial);
    assert.equal(r.final[STORAGE_KEYS.LEARNED], '[1,2,3]');
    assert.equal(r.final[STORAGE_KEYS.FAVORITES], '[2]');
    assert.equal(r.final[STORAGE_KEYS.STREAK], '6');
    assert.equal(r.final[STORAGE_KEYS.DAILY_GOAL], '15');
    for (const k of Object.keys(initial).filter(k => k.startsWith('mochi_'))) assert.equal(r.final[k], initial[k], `${k} bị xoá/đổi`);
    assert.deepEqual(r.log.filter(w => w.op !== 'set'), []);
  });

  test('KNOWN (thấp, hành vi cũ): doc cloud có streak nhưng lastDate rỗng → lần mở kế tiếp checkStreak() đặt streak về 1', async () => {
    const cloudDoc = oldProgressDoc({ streak: 7, lastDate: '' });
    await login({ cloudDoc, local: cloudDoc, extraLS: { [ACTIVE_UID_KEY]: 'u1' } });
    assert.equal(LS.get(STORAGE_KEYS.STREAK), '7');
    assert.equal(LS.has(STORAGE_KEYS.LAST_DATE), false);
    const r = openApp(Object.fromEntries(LS));
    assert.equal(r.final[STORAGE_KEYS.STREAK], '1');
  });

  test('khoá mới đã có thì mochi_* cũ không ghi đè (dữ liệu hiện hành thắng)', () => {
    const initial = { [STORAGE_KEYS.LEARNED]: '[9,8]', mochi_learned_words: '[1,2,3]', [STORAGE_KEYS.LAST_DATE]: TODAY, [STORAGE_KEYS.STREAK]: '2' };
    const r = openApp(initial);
    assert.equal(r.final[STORAGE_KEYS.LEARNED], '[9,8]');
  });

  test('phiên dở cũ (active_test version:1 / mistake practice v:1 / flashcard_state) nằm nguyên, không bị mở app xoá', () => {
    const initial = rawOld(oldProgressDoc({ lastDate: TODAY }), {
      myenglishlib_active_test: { version: 1, timestamp: Date.now(), type: 'quiz', engineState: { questions: [] } },
      myenglishlib_active_mistake_practice: { version: 1, timestamp: Date.now() },
      myenglishlib_flashcard_state: { version: 1, lastStage: '2', stages: { 2: { currentIndex: 3, isCompleted: false } } }
    });
    const r = openApp(initial);
    assert.deepEqual(r.log, []);
    for (const k of ['myenglishlib_active_test', 'myenglishlib_active_mistake_practice', 'myenglishlib_flashcard_state']) assert.equal(r.final[k], initial[k]);
  });

  test('resetToDefault: xoá sạch tiến độ + khoá phiên (hành vi đăng xuất), và chỉ gọi từ auth.js::_handleLogoutCleanup', () => {
    seedOldLocalStorage(oldProgressDoc({ lastDate: TODAY }), {
      [ACTIVE_UID_KEY]: 'u1', [SYNC_META_KEY]: { uid: 'u1', dirty: true }, mochi_learned_words: '[1]',
      myenglishlib_active_test: { version: 1 }, myenglishlib_user_cache: { uid: 'u1' }
    });
    storage.resetToDefault();
    assert.equal(LS.get(STORAGE_KEYS.LEARNED), '[]');
    assert.equal(LS.get(STORAGE_KEYS.WORD_PROGRESS), '{}');
    assert.equal(LS.has(ACTIVE_UID_KEY), false);
    assert.equal(LS.has('mochi_learned_words'), false);
    assert.equal(LS.has('myenglishlib_active_test'), false);

    // Nơi gọi: quét toàn bộ js/ và các trang html
    const callers = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(js|mjs|html)$/.test(name)) {
          const src = readFileSync(p, 'utf8');
          src.split('\n').forEach((line, i) => {
            if (/\bresetToDefault\s*\(/.test(line) && !/^\s*(resetToDefault\s*\(\)\s*\{|\/\/|\*)/.test(line)) callers.push(`${p.slice(ROOT.length + 1).replace(/\\/g, '/')}:${i + 1}`);
          });
        }
      }
    };
    walk(join(ROOT, 'js'));
    for (const f of readdirSync(ROOT).filter(n => n.endsWith('.html'))) {
      const src = read(f);
      if (/\bresetToDefault\s*\(/.test(src)) callers.push(f);
    }
    assert.equal(callers.length, 1, `resetToDefault được gọi ở: ${callers.join(', ')}`);
    assert.match(callers[0], /^js\/core\/auth\.js:/);
    const auth = read('js/core/auth.js');
    const handler = auth.match(/_handleLogoutCleanup\(\) \{[\s\S]*?\n {2}\}\n/)[0];
    assert.match(handler, /storage\.resetToDefault\(\)/);
    // _handleLogoutCleanup chỉ gọi từ: logOut() (2 chỗ) và nhánh "user === null mà vẫn còn ACTIVE_UID"
    const uses = [...auth.matchAll(/this\._handleLogoutCleanup\(\)/g)].length;
    assert.equal(uses, 3);
    assert.match(auth, /if \(activeUid\) \{[\s\S]{0,200}this\._handleLogoutCleanup\(\)/);
  });

  test('khoá tiến độ chỉ bị storage.js/sync.js ghi (không có module khác ghi thẳng STORAGE_KEYS ngoài hai file này + trang)', () => {
    const offenders = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name.endsWith('.js')) {
          const rel = p.slice(ROOT.length + 1).replace(/\\/g, '/');
          if (rel === 'js/core/storage.js' || rel === 'js/core/sync.js') continue;
          const src = readFileSync(p, 'utf8');
          if (/localStorage\.(setItem|removeItem)\(\s*(STORAGE_KEYS\.|'myenglishlib_(learned_words|favorite_words|daily_streak|last_active_date|daily_goal|today_learned_ids|study_time_seconds|completed_tests|word_progress|stages_progress|test_attempts)')/.test(src)) offenders.push(rel);
        }
      }
    };
    walk(join(ROOT, 'js'));
    assert.deepEqual(offenders, []);
  });
});
