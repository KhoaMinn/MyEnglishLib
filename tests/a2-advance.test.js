import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  A2_ADVANCE_STAGE, isA2AdvanceId, giftProgress, isA2AdvanceUnlocked
} from '../js/core/progress/a2-advance.js';
import {
  getStage, stageParam, visibleStages, baseWordsOnly, baseMaxWordId, stageOfWord
} from '../js/core/practice/stages.js';
import { parseStage, parseSetup, setupToSearch } from '../js/core/practice/setup.js';

const base = JSON.parse(readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8')).words;
const adv = JSON.parse(readFileSync(new URL('../vocabulary_a2_advance.json', import.meta.url), 'utf8')).words;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

describe('A2 Nâng Cao: dữ liệu khớp chặng 11', () => {
  test('mọi id của file A2 Nâng Cao nằm trong chặng a2_advance, liền nhau từ 881', () => {
    assert.equal(A2_ADVANCE_STAGE, 11);
    assert.deepEqual(adv.map(w => w.id), range(881, 880 + adv.length));
    assert.ok(adv.every(w => stageOfWord(w.id) === 11));
    assert.deepEqual(getStage('a2_advance').wordRange, [881, 880 + adv.length]);
  });

  test('bộ 880 từ không có id nào của A2 Nâng Cao', () => {
    assert.equal(baseMaxWordId(), 880);
    assert.ok(base.every(w => !isA2AdvanceId(w.id)));
  });
});

describe('giftProgress', () => {
  test('chỉ đếm id đã học thuộc bộ 880, bỏ qua id A2 Nâng Cao và id lạ', () => {
    const p = giftProgress([1, 2, '3', 881, 5000], base);
    assert.equal(p.learned, 3);
    assert.equal(p.total, 880);
    assert.equal(p.ready, false);
  });

  test('học đủ 880 từ thì ready, kể cả khi danh sách từ có lẫn A2 Nâng Cao', () => {
    const p = giftProgress(range(1, 880), [...base, ...adv]);
    assert.deepEqual(p, { learned: 880, total: 880, percent: 100, ready: true });
  });
});

describe('isA2AdvanceUnlocked', () => {
  test('chưa mở quà, chưa học từ A2 Nâng Cao nào → khoá (kể cả đã đủ 880 từ)', () => {
    assert.equal(isA2AdvanceUnlocked({ learnedIds: range(1, 880), opened: false }), false);
  });
  test('máy này đã bấm Mở Quà → mở', () => {
    assert.equal(isA2AdvanceUnlocked({ learnedIds: [], opened: true }), true);
  });
  test('đã học một từ A2 Nâng Cao (mở ở máy khác, đồng bộ về) → mở', () => {
    assert.equal(isA2AdvanceUnlocked({ learnedIds: [5, '900'], opened: false }), true);
  });
});

describe('chặng a2_advance trong URL và danh sách chặng', () => {
  test('URL nhận cả key lẫn số, ghi ra bằng key', () => {
    assert.equal(getStage('a2_advance').stage, 11);
    assert.equal(getStage('11').stage, 11);
    assert.equal(stageParam(11), 'a2_advance');
    assert.equal(stageParam(3), '3');
    assert.equal(parseStage('a2_advance'), 11);
    assert.equal(parseStage('12'), 'all');
  });

  test('checkpoint chặng A2 Nâng Cao giữ đúng chặng qua URL', () => {
    const s = parseSetup('?mode=checkpoint&stage=a2_advance');
    assert.equal(s.isCheckpoint, true);
    assert.equal(s.stage, 11);
    assert.match(setupToSearch(s), /stage=a2_advance/);
  });

  test('chặng 11 chỉ hiện khi bộ từ đã tải có từ A2 Nâng Cao', () => {
    assert.equal(visibleStages(base).length, 10);
    assert.equal(visibleStages([...base, ...adv]).length, 11);
  });

  test('baseWordsOnly bỏ từ A2 Nâng Cao (bộ từ của lượt có xếp hạng)', () => {
    assert.equal(baseWordsOnly([...base, ...adv]).length, 880);
  });
});
