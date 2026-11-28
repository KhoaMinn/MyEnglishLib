import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAPSHOT_KEYS,
  MAX_ATTEMPTS,
  normalizeSnapshot,
  sameSnapshot,
  mergeWordProgress,
  mergeStages,
  mergeAttempts,
  mergeSameUser,
  mergeGuestIntoCloud,
  leaderboardStats,
  leaderboardKey
} from '../js/core/sync/merge.js';

// ---- helpers ----

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

function wp(overrides = {}) {
  return {
    status: 'learning', box: 1, dueAt: null, correctCount: 0, wrongCount: 0,
    consecutiveCorrect: 0, lastReviewedAt: null, lastWrongAt: null,
    firstLearnedAt: null, resolvedManually: false, ...overrides
  };
}

const sorted = (arr) => [...arr].sort((a, b) => a - b);

const D1 = 'Thu Nov 26 2026';
const D2 = 'Fri Nov 27 2026';
const D3 = 'Sat Nov 28 2026';

// ---- constants ----

test('SNAPSHOT_KEYS and MAX_ATTEMPTS', () => {
  assert.deepEqual([...SNAPSHOT_KEYS], ['learned', 'favorites', 'streak', 'lastDate', 'dailyGoal',
    'todayLearned', 'studyTime', 'completedTests', 'wordProgress', 'stages', 'attempts']);
  assert.equal(MAX_ATTEMPTS, 50);
});

// ---- normalizeSnapshot ----

test('normalizeSnapshot: null / garbage → full defaults, never throws', () => {
  const expected = {
    learned: [], favorites: [], streak: 1, lastDate: '', dailyGoal: 10, todayLearned: [],
    studyTime: 0, completedTests: 0, wordProgress: {},
    stages: { '1': { unlocked: true, completed: false, bestScore: 0, attempts: 0 } },
    attempts: []
  };
  for (const input of [null, undefined, 42, 'str', [], true, {}]) {
    assert.deepEqual(normalizeSnapshot(input), expected, `input ${JSON.stringify(input)}`);
  }
  const garbage = normalizeSnapshot({
    learned: 'x', favorites: null, streak: -3, lastDate: 123, dailyGoal: 'abc',
    todayLearned: {}, studyTime: 'NaN', completedTests: -1, wordProgress: [1, 2],
    stages: 'no', attempts: { 0: {} }
  });
  assert.deepEqual(garbage, expected);
});

test('normalizeSnapshot: drops extra keys like updatedAt', () => {
  const n = normalizeSnapshot({ learned: [1], updatedAt: 123, foo: 'bar' });
  assert.deepEqual(Object.keys(n).sort(), [...SNAPSHOT_KEYS].sort());
  assert.equal('updatedAt' in n, false);
});

test('normalizeSnapshot: coerces and de-duplicates ids, removes NaN/0', () => {
  const n = normalizeSnapshot({
    learned: ['3', 3, 1, '1', 0, '0', 'abc', NaN, null, 7],
    favorites: [2, '2', 2],
    todayLearned: ['5', 5, 0]
  });
  assert.deepEqual(n.learned, [3, 1, 7]);
  assert.deepEqual(n.favorites, [2]);
  assert.deepEqual(n.todayLearned, [5]);
});

test('normalizeSnapshot: keeps valid values, numeric strings coerced', () => {
  const stages = { '1': { unlocked: true, completed: true, bestScore: 90, attempts: 2 }, '2': { unlocked: true } };
  const n = normalizeSnapshot({
    streak: '4', lastDate: D3, dailyGoal: '20', studyTime: '600', completedTests: 3,
    wordProgress: { '5': wp({ status: 'review' }), '6': 'garbage' },
    stages,
    attempts: [{ id: 'a', timestamp: 1 }, null, 'x']
  });
  assert.equal(n.streak, 4);
  assert.equal(n.lastDate, D3);
  assert.equal(n.dailyGoal, 20);
  assert.equal(n.studyTime, 600);
  assert.equal(n.completedTests, 3);
  assert.deepEqual(Object.keys(n.wordProgress), ['5']);
  assert.deepEqual(n.stages, stages);
  assert.notEqual(n.stages, stages);
  assert.deepEqual(n.attempts, [{ id: 'a', timestamp: 1 }]);
});

test('normalizeSnapshot: default stage only when stages missing/empty', () => {
  assert.deepEqual(normalizeSnapshot({ stages: {} }).stages,
    { '1': { unlocked: true, completed: false, bestScore: 0, attempts: 0 } });
  assert.deepEqual(normalizeSnapshot({ stages: { '3': { unlocked: true } } }).stages,
    { '3': { unlocked: true } });
});

test('normalizeSnapshot: idempotent', () => {
  const s = { learned: ['2', 1], streak: 3, wordProgress: { '1': wp() }, updatedAt: 5 };
  const once = normalizeSnapshot(s);
  assert.deepEqual(normalizeSnapshot(once), once);
});

// ---- sameSnapshot ----

test('sameSnapshot: ignores set ordering and key ordering', () => {
  const a = { learned: [1, 2, 3], favorites: [4, 5], todayLearned: [1, 2], streak: 2,
    wordProgress: { '1': { status: 'learning', box: 1 } } };
  const b = { wordProgress: { '1': { box: 1, status: 'learning' } }, streak: 2,
    todayLearned: [2, 1], favorites: [5, 4], learned: ['3', 1, 2, 2] };
  assert.equal(sameSnapshot(a, b), true);
});

test('sameSnapshot: ignores extra keys and missing-vs-default', () => {
  assert.equal(sameSnapshot({}, { updatedAt: 99, streak: 1, dailyGoal: 10 }), true);
  assert.equal(sameSnapshot(null, normalizeSnapshot(null)), true);
});

test('sameSnapshot: detects real differences', () => {
  assert.equal(sameSnapshot({ learned: [1] }, { learned: [1, 2] }), false);
  assert.equal(sameSnapshot({ studyTime: 10 }, { studyTime: 11 }), false);
  assert.equal(sameSnapshot({ wordProgress: { '1': wp({ box: 1 }) } }, { wordProgress: { '1': wp({ box: 2 }) } }), false);
  assert.equal(sameSnapshot({ lastDate: D1 }, { lastDate: D2 }), false);
});

test('sameSnapshot: attempts compared by id list in order', () => {
  const x = [{ id: 'a', timestamp: 2 }, { id: 'b', timestamp: 1 }];
  const y = [{ id: 'a', timestamp: 2, score: 5 }, { id: 'b', timestamp: 1 }];
  assert.equal(sameSnapshot({ attempts: x }, { attempts: y }), true);
  assert.equal(sameSnapshot({ attempts: x }, { attempts: [...x].reverse() }), false);
});

// ---- mergeWordProgress ----

test('mergeWordProgress: newer lastReviewedAt wins whole record, counts max\'d', () => {
  const a = { '1': wp({ status: 'mastered', box: 5, dueAt: 900, consecutiveCorrect: 5,
    correctCount: 10, wrongCount: 1, lastReviewedAt: 100, lastWrongAt: 50, firstLearnedAt: 10 }) };
  const b = { '1': wp({ status: 'learning', box: 1, dueAt: 300, consecutiveCorrect: 0,
    correctCount: 4, wrongCount: 3, lastReviewedAt: 200, lastWrongAt: 200, firstLearnedAt: 20 }) };
  const m = mergeWordProgress(a, b)['1'];
  // trạng thái SRS từ b (mới hơn), nhất quán với nhau
  assert.equal(m.status, 'learning');
  assert.equal(m.box, 1);
  assert.equal(m.dueAt, 300);
  assert.equal(m.consecutiveCorrect, 0);
  assert.equal(m.lastReviewedAt, 200);
  // counters overlay
  assert.equal(m.correctCount, 10);
  assert.equal(m.wrongCount, 3);
  assert.equal(m.lastWrongAt, 200);
  assert.equal(m.firstLearnedAt, 10);
  assert.equal(m.resolvedManually, false);
});

test('mergeWordProgress: tie or both null → first arg wins', () => {
  const a = { '1': wp({ status: 'review', box: 3, lastReviewedAt: 100 }) };
  const b = { '1': wp({ status: 'learning', box: 1, lastReviewedAt: 100 }) };
  assert.equal(mergeWordProgress(a, b)['1'].status, 'review');
  assert.equal(mergeWordProgress(b, a)['1'].status, 'learning');

  const an = { '1': wp({ status: 'review', box: 3 }) };
  const bn = { '1': wp({ status: 'learning', box: 1 }) };
  assert.equal(mergeWordProgress(an, bn)['1'].box, 3);

  // a null, b có giá trị → b thắng
  const bt = { '1': wp({ status: 'learning', box: 1, lastReviewedAt: 5 }) };
  assert.equal(mergeWordProgress(an, bt)['1'].box, 1);
});

test('mergeWordProgress: null handling for lastWrongAt/firstLearnedAt, OR resolvedManually', () => {
  const a = { '1': wp({ lastWrongAt: null, firstLearnedAt: null, resolvedManually: true }) };
  const b = { '1': wp({ lastWrongAt: null, firstLearnedAt: 30 }) };
  const m = mergeWordProgress(a, b)['1'];
  assert.equal(m.lastWrongAt, null);
  assert.equal(m.firstLearnedAt, 30);
  assert.equal(m.resolvedManually, true);
  const m2 = mergeWordProgress({ '1': wp({ lastWrongAt: 7 }) }, { '1': wp() })['1'];
  assert.equal(m2.lastWrongAt, 7);
});

test('mergeWordProgress: one-sided ids copied, garbage tolerated', () => {
  const m = mergeWordProgress({ '1': wp({ box: 2 }) }, { '2': wp({ box: 4 }) });
  assert.deepEqual(Object.keys(m).sort(), ['1', '2']);
  assert.equal(m['1'].box, 2);
  assert.equal(m['2'].box, 4);
  assert.deepEqual(mergeWordProgress(null, undefined), {});
  assert.deepEqual(Object.keys(mergeWordProgress({ '1': 'bad' }, { '1': wp() })), ['1']);
});

// ---- mergeStages ----

test('mergeStages: OR / max / earliest completedAt / max lastAttemptAt', () => {
  const a = { '1': { unlocked: true, completed: false, bestScore: 60, attempts: 3, lastAttemptAt: 100, note: 'a' } };
  const b = { '1': { unlocked: false, completed: true, bestScore: 80, attempts: 2, lastAttemptAt: 200, completedAt: 150, extra: 'b', note: 'b' } };
  const m = mergeStages(a, b)['1'];
  assert.deepEqual(m, {
    unlocked: true, completed: true, bestScore: 80, attempts: 3,
    lastAttemptAt: 200, completedAt: 150, extra: 'b', note: 'a'
  });
  const both = mergeStages({ '1': { completedAt: 300 } }, { '1': { completedAt: 150 } })['1'];
  assert.equal(both.completedAt, 150);
});

test('mergeStages: sumAttempts option', () => {
  const a = { '1': { attempts: 3 } };
  const b = { '1': { attempts: 2 } };
  assert.equal(mergeStages(a, b)['1'].attempts, 3);
  assert.equal(mergeStages(a, b, { sumAttempts: true })['1'].attempts, 5);
});

test('mergeStages: omits lastAttemptAt/completedAt when neither side has them', () => {
  const m = mergeStages({ '1': { unlocked: true, completedAt: null } }, { '2': { unlocked: true } });
  assert.equal('lastAttemptAt' in m['1'], false);
  assert.equal('completedAt' in m['1'], false);
  assert.equal('completedAt' in m['2'], false);
  assert.equal(m['2'].unlocked, true);
});

// ---- mergeAttempts ----

test('mergeAttempts: dedupes by id, drops id-less, sorts desc', () => {
  const a = [{ id: 'x', timestamp: 10, from: 'a' }, { timestamp: 99 }, null];
  const b = [{ id: 'x', timestamp: 10, from: 'b' }, { id: 'y', timestamp: 30 }, { id: 'z', timestamp: 20 }];
  const m = mergeAttempts(a, b);
  assert.deepEqual(m.map(t => t.id), ['y', 'z', 'x']);
  assert.equal(m.find(t => t.id === 'x').from, 'a');
  assert.deepEqual(mergeAttempts(null, 'bad'), []);
});

test('mergeAttempts: caps at MAX_ATTEMPTS keeping newest', () => {
  const a = Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, timestamp: i * 2 }));
  const b = Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, timestamp: i * 2 + 1 }));
  const m = mergeAttempts(a, b);
  assert.equal(m.length, MAX_ATTEMPTS);
  assert.equal(m[0].timestamp, 79);
  assert.equal(m[MAX_ATTEMPTS - 1].timestamp, 30);
  for (let i = 1; i < m.length; i++) assert.ok(m[i - 1].timestamp >= m[i].timestamp);
});

// ---- mergeSameUser ----

test('mergeSameUser: local favorites, union learned, max counters', () => {
  const local = { learned: [1, 2], favorites: [2], studyTime: 500, completedTests: 2, dailyGoal: 15 };
  const cloud = { learned: [2, 3], favorites: [2, 3, 4], studyTime: 800, completedTests: 1, dailyGoal: 20 };
  const m = mergeSameUser(local, cloud);
  assert.deepEqual(sorted(m.learned), [1, 2, 3]);
  assert.deepEqual(m.favorites, [2]);
  assert.equal(m.studyTime, 800);
  assert.equal(m.completedTests, 2);
  assert.equal(m.dailyGoal, 15);
});

test('mergeSameUser: dailyGoal local ?? cloud ?? 10', () => {
  assert.equal(mergeSameUser({}, { dailyGoal: 20 }).dailyGoal, 20);
  assert.equal(mergeSameUser({}, {}).dailyGoal, 10);
  assert.equal(mergeSameUser({ dailyGoal: 5 }, { dailyGoal: 20 }).dailyGoal, 5);
});

test('mergeSameUser: newer lastDate wins streak + todayLearned', () => {
  const local = { streak: 2, lastDate: D3, todayLearned: [7] };
  const cloud = { streak: 9, lastDate: D2, todayLearned: [1, 2] };
  const m = mergeSameUser(local, cloud);
  assert.equal(m.lastDate, D3);
  assert.equal(m.streak, 2);
  assert.deepEqual(m.todayLearned, [7]);

  const m2 = mergeSameUser(cloud, local);
  assert.equal(m2.lastDate, D3);
  assert.equal(m2.streak, 2);
  assert.deepEqual(m2.todayLearned, [7]);
});

test('mergeSameUser: same lastDate → streak max, todayLearned union', () => {
  const m = mergeSameUser(
    { streak: 3, lastDate: D3, todayLearned: [1, 2] },
    { streak: 5, lastDate: D3, todayLearned: [2, 3] }
  );
  assert.equal(m.lastDate, D3);
  assert.equal(m.streak, 5);
  assert.deepEqual(sorted(m.todayLearned), [1, 2, 3]);
});

test('mergeSameUser: empty/invalid lastDate loses to a real date', () => {
  const m = mergeSameUser({ streak: 4, lastDate: '' }, { streak: 2, lastDate: D1, todayLearned: [9] });
  assert.equal(m.lastDate, D1);
  assert.equal(m.streak, 2);
  assert.deepEqual(m.todayLearned, [9]);
  const m2 = mergeSameUser({ lastDate: 'garbage', streak: 3 }, { lastDate: D1, streak: 1 });
  assert.equal(m2.lastDate, D1);
});

test('mergeSameUser: stages max attempts, wordProgress/attempts merged, full normalized snapshot', () => {
  const local = {
    wordProgress: { '1': wp({ box: 3, lastReviewedAt: 300 }) },
    stages: { '1': { unlocked: true, attempts: 4 } },
    attempts: [{ id: 'l', timestamp: 2 }],
    updatedAt: 1
  };
  const cloud = {
    wordProgress: { '1': wp({ box: 1, lastReviewedAt: 100 }), '2': wp() },
    stages: { '1': { unlocked: true, attempts: 3 }, '2': { unlocked: true } },
    attempts: [{ id: 'c', timestamp: 5 }]
  };
  const m = mergeSameUser(local, cloud);
  assert.deepEqual(Object.keys(m).sort(), [...SNAPSHOT_KEYS].sort());
  assert.equal(m.wordProgress['1'].box, 3);
  assert.ok(m.wordProgress['2']);
  assert.equal(m.stages['1'].attempts, 4);
  assert.ok(m.stages['2'].unlocked);
  assert.deepEqual(m.attempts.map(a => a.id), ['c', 'l']);
});

// ---- mergeGuestIntoCloud ----

test('mergeGuestIntoCloud: sums studyTime/completedTests, unions sets, max streak', () => {
  const guest = { learned: [1, 2], favorites: [5], todayLearned: [1], studyTime: 120, completedTests: 2, streak: 1, lastDate: D3 };
  const cloud = { learned: [2, 3], favorites: [6], todayLearned: [3], studyTime: 1000, completedTests: 10, streak: 7, lastDate: D2 };
  const m = mergeGuestIntoCloud(guest, cloud);
  assert.equal(m.studyTime, 1120);
  assert.equal(m.completedTests, 12);
  assert.deepEqual(sorted(m.learned), [1, 2, 3]);
  assert.deepEqual(sorted(m.favorites), [5, 6]);
  // khác ngày: todayLearned lấy của bên có lastDate mới hơn (guest, D3)
  assert.deepEqual(sorted(m.todayLearned), [1]);
  const sameDay = mergeGuestIntoCloud({ todayLearned: [1], lastDate: D2 }, { todayLearned: [3], lastDate: D2 });
  assert.deepEqual(sorted(sameDay.todayLearned), [1, 3]);
  assert.equal(m.streak, 7);
  assert.equal(m.lastDate, D3);
  assert.equal(mergeGuestIntoCloud({ lastDate: D1 }, { lastDate: D2 }).lastDate, D2);
  assert.equal(mergeGuestIntoCloud({ lastDate: '' }, { lastDate: D2 }).lastDate, D2);
});

test('mergeGuestIntoCloud: dailyGoal guest ?? cloud ?? 10', () => {
  assert.equal(mergeGuestIntoCloud({ dailyGoal: 25 }, { dailyGoal: 15 }).dailyGoal, 25);
  assert.equal(mergeGuestIntoCloud({}, { dailyGoal: 15 }).dailyGoal, 15);
  assert.equal(mergeGuestIntoCloud(null, null).dailyGoal, 10);
});

test('mergeGuestIntoCloud: stage attempts summed, cloud fields preferred', () => {
  const guest = { stages: { '1': { unlocked: true, attempts: 2, bestScore: 90, label: 'g' } } };
  const cloud = { stages: { '1': { unlocked: true, attempts: 5, bestScore: 70, label: 'c' }, '2': { unlocked: true, attempts: 1 } } };
  const m = mergeGuestIntoCloud(guest, cloud);
  assert.equal(m.stages['1'].attempts, 7);
  assert.equal(m.stages['1'].bestScore, 90);
  assert.equal(m.stages['1'].label, 'c');
  assert.equal(m.stages['2'].attempts, 1);
});

test('mergeGuestIntoCloud: wordProgress and attempts merged', () => {
  const guest = { wordProgress: { '1': wp({ box: 2, lastReviewedAt: 50 }) }, attempts: [{ id: 'g', timestamp: 9 }] };
  const cloud = { wordProgress: { '1': wp({ box: 4, lastReviewedAt: 50 }) }, attempts: [{ id: 'c', timestamp: 1 }] };
  const m = mergeGuestIntoCloud(guest, cloud);
  assert.equal(m.wordProgress['1'].box, 2); // hoà → guest (đối số đầu của mergeWordProgress)
  assert.deepEqual(m.attempts.map(a => a.id), ['g', 'c']);
});

// ---- leaderboardStats ----

test('leaderboardStats: learnedCount = union of learned + non-new wordProgress', () => {
  const s = leaderboardStats({
    learned: [1, 2, '2'],
    wordProgress: {
      '2': wp({ status: 'review' }),
      '3': wp({ status: 'mastered' }),
      '4': wp({ status: 'new' }),
      '5': { box: 0 } // không có status → không tính
    },
    studyTime: 345, completedTests: 1, streak: 4
  });
  assert.deepEqual(s, {
    learnedCount: 3, studyTimeSeconds: 345, completedTests: 1, streak: 4, badge: 'Tân Binh Khởi Động'
  });
  assert.deepEqual(leaderboardStats(null), {
    learnedCount: 0, studyTimeSeconds: 0, completedTests: 0, streak: 1, badge: 'Tân Binh Khởi Động'
  });
});

test('leaderboardStats: badge thresholds', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
  const badge = (learned, tests) => leaderboardStats({ learned: ids(learned), completedTests: tests }).badge;
  assert.equal(badge(0, 0), 'Tân Binh Khởi Động');
  assert.equal(badge(49, 4), 'Tân Binh Khởi Động');
  assert.equal(badge(50, 0), 'Học Viên Tích Cực');
  assert.equal(badge(0, 5), 'Học Viên Tích Cực');
  assert.equal(badge(149, 14), 'Học Viên Tích Cực');
  assert.equal(badge(150, 0), 'Chiến Binh Bứt Phá');
  assert.equal(badge(0, 15), 'Chiến Binh Bứt Phá');
  assert.equal(badge(249, 29), 'Chiến Binh Bứt Phá');
  assert.equal(badge(250, 0), 'Bậc Thầy Cambridge');
  assert.equal(badge(0, 30), 'Bậc Thầy Cambridge');
});

// ---- leaderboardKey ----

test('leaderboardKey: stable within a 5-minute studyTime bucket', () => {
  const base = { learnedCount: 10, completedTests: 2, streak: 3, badge: 'Tân Binh Khởi Động' };
  const k = (t) => leaderboardKey({ ...base, studyTimeSeconds: t });
  assert.equal(k(300), k(315));
  assert.equal(k(300), k(599));
  assert.notEqual(k(599), k(600));
  assert.notEqual(k(0), k(300));
  assert.equal(k(0), k(299));
});

test('leaderboardKey: changes when counts / streak / badge change', () => {
  const base = { learnedCount: 10, completedTests: 2, streak: 3, studyTimeSeconds: 100, badge: 'Tân Binh Khởi Động' };
  const k0 = leaderboardKey(base);
  assert.equal(leaderboardKey({ ...base }), k0);
  assert.notEqual(leaderboardKey({ ...base, learnedCount: 11 }), k0);
  assert.notEqual(leaderboardKey({ ...base, completedTests: 3 }), k0);
  assert.notEqual(leaderboardKey({ ...base, streak: 4 }), k0);
  assert.notEqual(leaderboardKey({ ...base, badge: 'Học Viên Tích Cực' }), k0);
  assert.equal(typeof leaderboardKey(null), 'string');
});

test('leaderboardKey from leaderboardStats end-to-end', () => {
  const snap = { learned: [1, 2], studyTime: 610, completedTests: 1 };
  const k1 = leaderboardKey(leaderboardStats(snap));
  assert.equal(leaderboardKey(leaderboardStats({ ...snap, studyTime: 850 })), k1);
  assert.notEqual(leaderboardKey(leaderboardStats({ ...snap, studyTime: 900 })), k1);
  assert.notEqual(leaderboardKey(leaderboardStats({ ...snap, learned: [1, 2, 3] })), k1);
});

// ---- purity ----

test('inputs are not mutated (deep-frozen) and outputs do not alias inputs', () => {
  const local = deepFreeze({
    learned: [1, '2'], favorites: [3], streak: 2, lastDate: D3, dailyGoal: 10, todayLearned: [1],
    studyTime: 100, completedTests: 1,
    wordProgress: { '1': wp({ box: 2, lastReviewedAt: 10 }), '9': wp() },
    stages: { '1': { unlocked: true, completed: false, bestScore: 10, attempts: 1, completedAt: null } },
    attempts: [{ id: 'a', timestamp: 1 }, { timestamp: 2 }],
    updatedAt: 5
  });
  const cloud = deepFreeze({
    learned: [2, 4], favorites: [5], streak: 6, lastDate: D2, dailyGoal: 12, todayLearned: [4],
    studyTime: 200, completedTests: 3,
    wordProgress: { '1': wp({ box: 4, lastReviewedAt: 20 }), '4': wp({ status: 'review' }) },
    stages: { '1': { unlocked: true, completed: true, bestScore: 90, attempts: 2, completedAt: 7 }, '2': { unlocked: true } },
    attempts: [{ id: 'b', timestamp: 3 }]
  });
  const before = JSON.stringify([local, cloud]);

  const outputs = [
    normalizeSnapshot(local),
    mergeSameUser(local, cloud),
    mergeGuestIntoCloud(local, cloud),
    mergeWordProgress(local.wordProgress, cloud.wordProgress),
    mergeStages(local.stages, cloud.stages, { sumAttempts: true }),
    mergeAttempts(local.attempts, cloud.attempts),
    leaderboardStats(local)
  ];
  sameSnapshot(local, cloud);
  leaderboardKey(deepFreeze(leaderboardStats(cloud)));

  assert.equal(JSON.stringify([local, cloud]), before);

  // outputs are mutable new objects (not the frozen inputs)
  const n = outputs[0];
  assert.notEqual(n.wordProgress['1'], local.wordProgress['1']);
  n.wordProgress['1'].box = 99;
  n.stages['1'].bestScore = 99;
  n.attempts[0].timestamp = 99;
  const m = outputs[1];
  m.wordProgress['9'].box = 99;
  m.attempts.push({ id: 'z' });
  assert.equal(JSON.stringify([local, cloud]), before);
});

test('deterministic: same inputs → equal outputs', () => {
  const l = { learned: [3, 1], wordProgress: { '1': wp({ lastReviewedAt: 1 }) }, attempts: [{ id: 'a', timestamp: 1 }] };
  const c = { learned: [2], wordProgress: { '1': wp({ lastReviewedAt: 2 }) }, attempts: [{ id: 'b', timestamp: 1 }] };
  assert.deepEqual(mergeSameUser(l, c), mergeSameUser(l, c));
  assert.deepEqual(mergeGuestIntoCloud(l, c), mergeGuestIntoCloud(l, c));
});

test('mergeWordProgress: field lạ của bản ghi bên THUA không bị mất; field chuẩn lấy từ bên thắng', () => {
  const a = { '1': wp({ status: 'review', box: 3, lastReviewedAt: 100, ease: 2.5 }) };
  const b = { '1': wp({ status: 'learning', box: 1, lastReviewedAt: 200, tags: ['x'] }) };
  const m = mergeWordProgress(a, b)['1'];
  assert.equal(m.status, 'learning'); // b thắng
  assert.equal(m.box, 1);
  assert.equal(m.ease, 2.5);          // field lạ của a (bên thua) vẫn còn
  assert.deepEqual(m.tags, ['x']);
});
