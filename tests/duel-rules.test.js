import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  seededRandom, seededShuffle, duelLanes, duelTile, duelTally, teamTally, mateHoldsTile, duelTileDeadline,
  duelTimeLeftMs, canRejoinDuel, DUEL_REJOIN_MIN_LEFT_MS, DUEL_COUNTDOWN_MS,
  wordPoints, DUEL_SECONDS, DUEL_SPAWN_MS, DUEL_TILE_COUNT, DUEL_MISS_GRACE_MS, DUEL_FALL_SECONDS
} from '../js/engines/word-rain-rules.js';

describe('lịch thẻ tất định cho trận đấu', () => {
  test('cùng seed → cùng dãy số; khác seed → khác', () => {
    const a = seededRandom(42), b = seededRandom(42), c = seededRandom(43);
    const sa = [a(), a(), a()], sb = [b(), b(), b()], sc = [c(), c(), c()];
    assert.deepEqual(sa, sb);
    assert.notDeepEqual(sa, sc);
    sa.forEach(x => assert.ok(x >= 0 && x < 1));
  });

  test('xáo trộn tất định, giữ đủ phần tử, không đổi mảng gốc', () => {
    const ids = Array.from({ length: 50 }, (_, i) => i + 1);
    const x = seededShuffle(ids, 7), y = seededShuffle(ids, 7);
    assert.deepEqual(x, y);
    assert.deepEqual([...x].sort((m, n) => m - n), ids);
    assert.deepEqual(ids[0], 1);
    assert.notDeepEqual(x, ids);
  });

  test('làn: tất định, trong khoảng, thẻ sau không cùng làn thẻ trước', () => {
    for (const lanes of [2, 3]) {
      const l1 = duelLanes(99, 40, lanes), l2 = duelLanes(99, 40, lanes);
      assert.deepEqual(l1, l2);
      l1.forEach((lane, k) => {
        assert.ok(lane >= 0 && lane < lanes);
        if (k > 0) assert.notEqual(lane, l1[k - 1]);
      });
    }
  });

  test('thẻ thứ k: từ lặp vòng, ra đều nhịp', () => {
    const ids = [10, 20, 30];
    assert.deepEqual(duelTile(0, ids), { k: 0, wordId: 10, spawnMs: 0 });
    assert.deepEqual(duelTile(4, ids), { k: 4, wordId: 20, spawnMs: 4 * DUEL_SPAWN_MS });
    assert.equal(DUEL_TILE_COUNT, Math.ceil(DUEL_SECONDS * 1000 / DUEL_SPAWN_MS));
  });
});

describe('tính điểm trận đấu', () => {
  test('cộng điểm và số thẻ theo người giành, bỏ qua uid lạ', () => {
    const t = duelTally([
      { uid: 'a', points: 12 }, { uid: 'b', points: 20 }, { uid: 'a', points: 30 }, { uid: 'x', points: 99 }
    ], ['a', 'b']);
    assert.deepEqual(t, { a: { score: 42, words: 2 }, b: { score: 20, words: 1 } });
  });

});

describe('điểm đội tất định (chơi chung)', () => {
  const words = ['go', 'cat', 'apple', 'supermarket'];
  const wordOf = (k) => words[k % words.length];
  const END = Infinity;

  test('hai máy, cùng dữ liệu (thứ tự nhận khác nhau) → cùng kết quả', () => {
    const c1 = [{ k: 0, uid: 'a' }, { k: 1, uid: 'b' }, { k: 3, uid: 'a' }];
    const c2 = [{ k: 3, uid: 'a' }, { k: 0, uid: 'a' }, { k: 1, uid: 'b' }];
    const t1 = teamTally({ claims: c1, uids: ['a', 'b'], wordOf, elapsedMs: END });
    const t2 = teamTally({ claims: new Map(c2.map(c => [c.k, c])), uids: ['b', 'a'], wordOf, elapsedMs: END });
    assert.equal(t1.score, t2.score);
    assert.deepEqual(t1.missed, t2.missed);
    assert.equal(t1.bestCombo, t2.bestCombo);
    assert.deepEqual(t1.perUser, t2.perUser);
  });

  test('combo theo thứ tự thẻ: thẻ lỡ làm combo về 0, điểm tính lại từ từ (không tin điểm máy gửi)', () => {
    const t = teamTally({ claims: [{ k: 0, uid: 'a', points: 999 }, { k: 1, uid: 'b' }, { k: 3, uid: 'a' }], uids: ['a', 'b'], wordOf, elapsedMs: END });
    // k0 go x1 = 7, k1 cat x2 = 16, k2 lỡ, k3 supermarket x1 = 16
    assert.equal(t.score, 7 + 16 + 16);
    assert.equal(t.perUser.a.score, 23);
    assert.equal(t.perUser.b.score, 16);
    assert.ok(t.missed.includes(2));
    assert.equal(t.bestCombo, 2);
  });

  test('thẻ chưa tới hạn thì chưa tính lỡ; thẻ còn rơi lúc hết giờ không bao giờ tính lỡ', () => {
    const before = teamTally({ claims: [], uids: ['a', 'b'], wordOf, elapsedMs: duelTileDeadline(0) - 1 });
    assert.deepEqual(before.missed, []);
    const after = teamTally({ claims: [], uids: ['a', 'b'], wordOf, elapsedMs: duelTileDeadline(0) });
    assert.deepEqual(after.missed, [0]);
    const final = teamTally({ claims: [], uids: ['a', 'b'], wordOf, elapsedMs: END });
    const lastLanding = Math.max(...final.missed.map(k => k * DUEL_SPAWN_MS + DUEL_FALL_SECONDS * 1000));
    assert.ok(lastLanding <= DUEL_SECONDS * 1000);
    assert.ok(final.missed.length < DUEL_TILE_COUNT);
  });

  test('lượt phá tới trong khoảng chờ sau khi chạm đáy vẫn được tính, không thành lỡ', () => {
    const landed = DUEL_FALL_SECONDS * 1000 + DUEL_MISS_GRACE_MS / 2;
    const t = teamTally({ claims: [{ k: 0, uid: 'b' }], uids: ['a', 'b'], wordOf, elapsedMs: landed });
    assert.deepEqual(t.missed, []);
    assert.equal(t.score, wordPoints('go', 1, 1));
  });

  test('uid lạ không được tính', () => {
    const t = teamTally({ claims: [{ k: 0, uid: 'x' }], uids: ['a', 'b'], wordOf, elapsedMs: 0 });
    assert.equal(t.score, 0);
  });
});

describe('phân xử khoá thẻ', () => {
  test('đồng đội giữ thẻ mình không giữ → đồng đội giữ', () => {
    assert.equal(mateHoldsTile(3, { k: 5, lockAtMs: 10 }, { k: 3, lockAtMs: 20 }, true), true);
    assert.equal(mateHoldsTile(4, { k: 5, lockAtMs: 10 }, { k: 3, lockAtMs: 20 }, true), false);
  });

  test('cùng giữ một thẻ: ai giữ sớm hơn thắng — hai máy cho cùng kết luận', () => {
    const A = { k: 3, lockAtMs: 100 }, B = { k: 3, lockAtMs: 105 };
    const aSeesMate = mateHoldsTile(3, A, B, true);    // máy A (chủ phòng)
    const bSeesMate = mateHoldsTile(3, B, A, false);   // máy B (khách)
    assert.equal(aSeesMate, false);
    assert.equal(bSeesMate, true);
    assert.notEqual(aSeesMate, bSeesMate);             // đúng một người giữ, không ai cùng nhường
  });

  test('cùng mốc giờ → chủ phòng giữ', () => {
    const A = { k: 3, lockAtMs: 100 }, B = { k: 3, lockAtMs: 100 };
    assert.equal(mateHoldsTile(3, A, B, true), false);
    assert.equal(mateHoldsTile(3, B, A, false), true);
  });
});

describe('vào lại lượt đang chơi dở', () => {
  const start = 1_000_000;
  const end = start + DUEL_COUNTDOWN_MS + DUEL_SECONDS * 1000;
  test('thời gian còn lại tính cả đếm ngược', () => {
    assert.equal(duelTimeLeftMs(start, start), DUEL_COUNTDOWN_MS + DUEL_SECONDS * 1000);
    assert.equal(duelTimeLeftMs(start, end), 0);
  });
  test('vào lại được khi còn đủ thời gian, kể cả lúc đang đếm ngược', () => {
    assert.equal(canRejoinDuel(start, start + 1000), true);
    assert.equal(canRejoinDuel(start, end - DUEL_REJOIN_MIN_LEFT_MS), true);
  });
  test('sắp hết / đã hết giờ / thiếu giờ bắt đầu → không vào lại', () => {
    assert.equal(canRejoinDuel(start, end - DUEL_REJOIN_MIN_LEFT_MS + 1), false);
    assert.equal(canRejoinDuel(start, end + 60000), false);
    assert.equal(canRejoinDuel(0, start), false);
    assert.equal(canRejoinDuel(NaN, start), false);
  });
});
