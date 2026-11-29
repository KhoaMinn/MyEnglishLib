import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEADERBOARD_LIMITS,
  compareEntries,
  sortEntries,
  rankOf,
  rankFromGreaterCount,
  toMillis,
  resolveActivityTime,
  isOnline,
  minutesSinceActive,
  createThrottle,
  buildLeaderboardPayload,
  isRankVisible,
  activityStatus
} from '../js/core/leaderboard-rank.js';

const NOW = 1_700_000_000_000;
const MIN = 60 * 1000;

test('sortEntries: learnedCount desc, then studyTime desc, then name', () => {
  const list = [
    { id: 'a', displayName: 'Bình', learnedCount: 10, studyTimeSeconds: 100 },
    { id: 'b', displayName: 'An', learnedCount: 10, studyTimeSeconds: 100 },
    { id: 'c', displayName: 'Cường', learnedCount: 10, studyTimeSeconds: 500 },
    { id: 'd', displayName: 'Dũng', learnedCount: 20, studyTimeSeconds: 1 }
  ];
  const out = sortEntries(list).map(u => u.id);
  assert.deepEqual(out, ['d', 'c', 'b', 'a']);
  assert.deepEqual(list.map(u => u.id), ['a', 'b', 'c', 'd'], 'input is not mutated');
});

test('compareEntries ignores updatedAt (active users must not lose ties)', () => {
  const stale = { id: 'x', displayName: 'Z', learnedCount: 5, studyTimeSeconds: 10, updatedAt: 1 };
  const fresh = { id: 'y', displayName: 'A', learnedCount: 5, studyTimeSeconds: 99, updatedAt: NOW };
  assert.ok(compareEntries(fresh, stale) < 0);
  const freshSame = { ...fresh, studyTimeSeconds: 10 };
  // same score/time: decided by name, not by updatedAt
  assert.ok(compareEntries(freshSame, stale) < 0);
  assert.ok(compareEntries({ ...stale, displayName: 'A' }, { ...freshSame, displayName: 'B' }) < 0);
});

test('compareEntries falls back to id and tolerates missing fields', () => {
  assert.ok(compareEntries({ id: 'a' }, { id: 'b' }) < 0);
  assert.equal(compareEntries({ id: 'a' }, { id: 'a' }), 0);
  assert.ok(compareEntries({ id: 'a', learnedCount: 'x' }, { id: 'b', learnedCount: 1 }) > 0);
});

test('rankOf returns 1-based rank or null', () => {
  const list = [
    { id: 'a', learnedCount: 1 },
    { id: 'b', learnedCount: 9 },
    { id: 'c', learnedCount: 5 }
  ];
  assert.equal(rankOf(list, 'b'), 1);
  assert.equal(rankOf(list, 'c'), 2);
  assert.equal(rankOf(list, 'a'), 3);
  assert.equal(rankOf(list, 'zzz'), null);
});

test('rankFromGreaterCount', () => {
  assert.equal(rankFromGreaterCount(0), 1);
  assert.equal(rankFromGreaterCount(50), 51);
  assert.equal(rankFromGreaterCount(-1), null);
  assert.equal(rankFromGreaterCount(NaN), null);
  assert.equal(rankFromGreaterCount(undefined), null);
});

test('toMillis accepts numbers, Timestamp-likes, dates; rejects junk', () => {
  assert.equal(toMillis(123), 123);
  assert.equal(toMillis({ toMillis: () => 456 }), 456);
  assert.equal(toMillis(new Date(789)), 789);
  assert.equal(toMillis('not a date'), null);
  assert.equal(toMillis(null), null);
  assert.equal(toMillis(undefined), null);
  assert.equal(toMillis(0), null);
  assert.equal(toMillis(true), null);
});

test('isOnline: recent lastActive is online, old is not', () => {
  assert.equal(isOnline({ lastActive: NOW - MIN }, NOW), true);
  assert.equal(isOnline({ lastActive: NOW - 4 * MIN - 59000 }, NOW), true);
  assert.equal(isOnline({ lastActive: NOW - 5 * MIN }, NOW), false);
  assert.equal(isOnline({ lastActive: NOW - 3 * 60 * MIN }, NOW), false);
});

test('isOnline: slight clock skew into the future is still fine', () => {
  assert.equal(isOnline({ lastActive: NOW + 2 * MIN }, NOW), true);
  assert.equal(isOnline({ lastActive: NOW + 5 * MIN }, NOW), true);
});

test('future-dated lastActive (> now + 5 min) is invalid, never "online forever"', () => {
  const far = NOW + 10 * 365 * 24 * 60 * MIN;
  assert.equal(isOnline({ lastActive: far }, NOW), false);
  assert.equal(resolveActivityTime({ lastActive: far }, NOW), null);
  assert.equal(minutesSinceActive({ lastActive: far }, NOW), null);
  // falls back to updatedAt when that one is valid
  assert.equal(resolveActivityTime({ lastActive: far, updatedAt: NOW - 90 * MIN }, NOW), NOW - 90 * MIN);
  assert.equal(isOnline({ lastActive: far, updatedAt: NOW - 90 * MIN }, NOW), false);
  assert.equal(minutesSinceActive({ lastActive: far, updatedAt: NOW - 90 * MIN }, NOW), 90);
  // both bogus
  assert.equal(isOnline({ lastActive: far, updatedAt: far }, NOW), false);
  // future lastActive + recent updatedAt: online comes from updatedAt only
  assert.equal(isOnline({ lastActive: far, updatedAt: NOW - MIN }, NOW), true);
});

test('missing timestamps: not online, no minutes', () => {
  assert.equal(isOnline({}, NOW), false);
  assert.equal(minutesSinceActive({}, NOW), null);
});

test('createThrottle: leading call, merged trailing call, then spaced again', () => {
  let clock = 1000;
  const timers = [];
  const calls = [];
  const th = createThrottle(() => calls.push(clock), 60000, {
    now: () => clock,
    setTimer: (f, ms) => { timers.push({ f, ms }); return timers.length; },
    clearTimer: () => { timers.length = 0; }
  });

  th.call();                       // leading
  assert.equal(calls.length, 1);

  clock += 10000;
  th.call(); th.call(); th.call(); // coalesced into one trailing run
  assert.equal(calls.length, 1);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 50000);

  clock += 50000;
  timers[0].f();                   // timer fires
  assert.equal(calls.length, 2);

  clock += 1000;
  th.call();                       // within wait again -> schedules, does not run
  assert.equal(calls.length, 2);
  assert.equal(timers.length, 2);

  th.cancel();
  assert.equal(timers.length, 0);
});

test('createThrottle: runs immediately again once the window has passed', () => {
  let clock = 0;
  let n = 0;
  const th = createThrottle(() => { n++; }, 1000, {
    now: () => clock,
    setTimer: () => { throw new Error('no timer expected'); },
    clearTimer: () => {}
  });
  th.call();
  clock = 1000;
  th.call();
  assert.equal(n, 2);
});

test('buildLeaderboardPayload: exact key set and rule-compatible values', () => {
  const p = buildLeaderboardPayload(
    { uid: 'u1', displayName: 'Học viên A', photoURL: 'https://x.test/a.png' },
    { learnedCount: 12, studyTimeSeconds: 3600, completedTests: 3, streak: 4, badge: 'Học Viên Tích Cực' },
    NOW
  );
  assert.deepEqual(Object.keys(p).sort(), [
    'badge', 'completedTests', 'displayName', 'lastActive', 'learnedCount',
    'photoURL', 'streak', 'studyTimeSeconds', 'uid', 'updatedAt'
  ]);
  assert.equal(p.uid, 'u1');
  assert.equal(p.updatedAt, NOW);
  assert.equal(p.lastActive, NOW);
  assert.equal(p.photoURL, 'https://x.test/a.png');
  assert.equal(p.learnedCount, 12);
});

test('buildLeaderboardPayload: clamps to rule limits, ints only, sanitises strings', () => {
  const L = LEADERBOARD_LIMITS;
  const p = buildLeaderboardPayload(
    { uid: 'u1', displayName: '   ', photoURL: 'http://insecure.test/a.png' },
    { learnedCount: 99999, studyTimeSeconds: 1e12, completedTests: 12.9, streak: -3, badge: 'x'.repeat(100) },
    NOW
  );
  assert.equal(p.displayName, 'Học viên');
  assert.equal(p.photoURL, '');
  assert.equal(p.learnedCount, L.learnedCount);
  assert.equal(p.studyTimeSeconds, L.studyTimeSeconds);
  assert.equal(p.completedTests, 12);
  assert.equal(p.streak, 0);
  assert.equal(p.badge.length, L.badgeLength);
  for (const k of ['learnedCount', 'studyTimeSeconds', 'completedTests', 'streak']) {
    assert.ok(Number.isInteger(p[k]) && p[k] >= 0);
  }

  const q = buildLeaderboardPayload(
    { uid: 'u1', displayName: 'n'.repeat(500), photoURL: 'https://x.test/' + 'a'.repeat(2000) },
    { learnedCount: NaN, studyTimeSeconds: undefined, completedTests: null, streak: 'abc' },
    NOW
  );
  assert.equal(q.displayName.length, L.displayNameLength);
  assert.equal(q.photoURL, '');
  assert.equal(q.learnedCount, 0);
  assert.equal(q.studyTimeSeconds, 0);
  assert.equal(q.badge, '');
});

test('isRankVisible: only ranks 1..20 are in the visible board', () => {
  assert.equal(isRankVisible(1), true);
  assert.equal(isRankVisible(20), true);
  assert.equal(isRankVisible(21), false);
  assert.equal(isRankVisible(null), false);
  assert.equal(isRankVisible('-'), false);
  assert.equal(isRankVisible(0), false);
});

test('activityStatus: current user has one consistent status', () => {
  assert.deepEqual(activityStatus({ isCurrentUser: true, isGuest: true }, NOW), { isOnline: false, text: 'Chưa đăng nhập' });
  assert.deepEqual(activityStatus({ isCurrentUser: true, isGuest: false }, NOW), { isOnline: true, text: 'Đang hoạt động' });
});

test('activityStatus: other users by last activity', () => {
  assert.equal(activityStatus({ lastActive: NOW - MIN }, NOW).isOnline, true);
  assert.equal(activityStatus({ lastActive: NOW - 11 * MIN }, NOW).text, 'Hoạt động 11 phút trước');
  assert.equal(activityStatus({ lastActive: NOW - 3 * 60 * MIN }, NOW).text, 'Hoạt động 3 giờ trước');
  assert.equal(activityStatus({ lastActive: NOW - 50 * 60 * MIN }, NOW).text, 'Hoạt động 2 ngày trước');
  assert.equal(activityStatus({}, NOW).text, 'Hoạt động gần đây');
});
