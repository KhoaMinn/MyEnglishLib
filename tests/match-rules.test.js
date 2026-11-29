import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  MATCH_MODES, normalizeMatchMode, matchGameId, buildLevels, levelFor, comboMultiplier, pairPoints, powerEarned,
  dealTiles, isPair, comboTimeBonus, COMBO_BONUS_SECONDS, isRankedMatch, FREEZE_AT_COMBO, HINT_AT_COMBO, MAX_MULTIPLIER
} from '../js/core/practice/match-rules.js';

const word = (id, w) => ({ id, word: w });

describe('Ghép Cặp: chế độ và lộ trình bàn', () => {
  test('chữ: một bàn 16 thẻ, không loa, không úp', () => {
    assert.deepEqual(buildLevels('text').map(l => [l.pairs, l.audio, l.down]), [[8, 0, false]]);
  });
  test('loa: 2 → 4 → 6 → 8 thẻ loa, không úp', () => {
    const lv = buildLevels('audio');
    assert.deepEqual(lv.map(l => l.audio), [2, 4, 6, 8]);
    assert.ok(lv.every(l => !l.down));
  });
  test('úp: 12 thẻ → 16 thẻ → xem trước ngắn hơn, không loa', () => {
    const lv = buildLevels('down');
    assert.deepEqual(lv.map(l => [l.pairs, l.peekMs]), [[6, 2500], [8, 2000], [8, 1200]]);
    assert.ok(lv.every(l => l.down && l.audio === 0));
  });
  test('mỗi chế độ chỉ một loại thẻ đặc biệt', () => {
    for (const m of MATCH_MODES) for (const l of buildLevels(m)) assert.ok(!(l.audio > 0 && l.down));
  });
  test('levelFor lặp bàn cuối', () => {
    const lv = buildLevels('audio');
    assert.equal(levelFor(1, lv), lv[0]);
    assert.equal(levelFor(99, lv), lv[lv.length - 1]);
    assert.equal(levelFor(0, lv), lv[0]);
  });
  test('chế độ lạ / thiếu → chữ; mỗi chế độ có bảng xếp hạng riêng', () => {
    assert.equal(normalizeMatchMode(undefined), 'text');
    assert.equal(normalizeMatchMode('sent'), 'text');
    assert.equal(new Set(MATCH_MODES.map(matchGameId)).size, MATCH_MODES.length);
    assert.equal(matchGameId('text'), 'matchPairs');
  });
});

describe('Ghép Cặp: điểm và phần thưởng', () => {
  test('hệ số: cứ 3 cặp liên tiếp thêm một bậc, tối đa 5', () => {
    assert.equal(comboMultiplier(1), 1);
    assert.equal(comboMultiplier(3), 2);
    assert.equal(comboMultiplier(6), 3);
    assert.equal(comboMultiplier(99), MAX_MULTIPLIER);
    assert.equal(pairPoints(3), 20);
  });
  test('Đóng Băng ở chuỗi 5, Gợi Ý ở chuỗi 8, chỉ đúng lúc chạm mốc', () => {
    assert.equal(powerEarned(FREEZE_AT_COMBO), 'freeze');
    assert.equal(powerEarned(HINT_AT_COMBO), 'hint');
    assert.equal(powerEarned(6), null);
    assert.equal(powerEarned(9), null);
  });
});

describe('Ghép Cặp: thưởng giờ theo chuỗi', () => {
  test('chuỗi 5, 10, 15… được thêm giờ; các mốc khác không', () => {
    assert.equal(comboTimeBonus(5), COMBO_BONUS_SECONDS);
    assert.equal(comboTimeBonus(10), COMBO_BONUS_SECONDS);
    assert.equal(comboTimeBonus(4), 0);
    assert.equal(comboTimeBonus(6), 0);
    assert.equal(comboTimeBonus(0), 0);
  });
});

describe('Ghép Cặp: chia thẻ', () => {
  test('mỗi từ ra một thẻ "từ" và một thẻ nghĩa; số thẻ loa theo bàn', () => {
    const words = [1, 2, 3, 4, 5, 6, 7, 8].map(i => word(i, 'w' + i));
    const tiles = dealTiles(words, { pairs: 8, audio: 4, down: false }, () => 0.5);
    assert.equal(tiles.length, 16);
    assert.equal(tiles.filter(t => t.kind === 'audio').length, 4);
    assert.equal(tiles.filter(t => t.kind === 'vi').length, 8);
    for (const w of words) {
      const mine = tiles.filter(t => t.wordId === w.id);
      assert.deepEqual(mine.map(t => t.side).sort(), ['clue', 'word']);
    }
  });
  test('isPair: cùng từ, khác phía', () => {
    const a = { wordId: 1, side: 'word' }, b = { wordId: 1, side: 'clue' }, c = { wordId: 2, side: 'clue' };
    assert.equal(isPair(a, b), true);
    assert.equal(isPair(a, c), false);
    assert.equal(isPair(a, { wordId: 1, side: 'word' }), false);
  });
});

describe('Ghép Cặp: xếp hạng', () => {
  test('chỉ khi Tất cả + Tất cả chặng (chế độ nào cũng vậy)', () => {
    assert.equal(isRankedMatch({ stage: 'all', status: 'all' }), true);
    assert.equal(isRankedMatch({ stage: 2, status: 'all' }), false);
    assert.equal(isRankedMatch({ stage: 'all', status: 'due' }), false);
  });
});
