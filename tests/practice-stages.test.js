import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getStages, getStage, stageOfWord, wordsInStage, stageWordCounts, stageCount
} from '../js/core/practice/stages.js';
import { TOTAL_STAGES } from '../js/core/progress/policy.js';
import { ROADMAP_STAGES } from '../js/data/roadmap-data.js';

const vocab = JSON.parse(readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8'));
const realWords = vocab.words;

describe('stage catalog', () => {
  test('stageCount() = mọi chặng; TOTAL_STAGES = số chặng thường (không tính A2 Nâng Cao mở bằng quà)', () => {
    assert.equal(stageCount(), ROADMAP_STAGES.length);
    assert.equal(ROADMAP_STAGES.filter(s => !s.gated).length, TOTAL_STAGES);
  });

  test('ranges start at 1, contiguous, non-overlapping, stages numbered 1..N', () => {
    const stages = getStages();
    assert.equal(stages[0].wordRange[0], 1);
    stages.forEach((s, i) => {
      assert.equal(s.stage, i + 1);
      const [start, end] = s.wordRange;
      assert.ok(start <= end, `stage ${s.stage} range ordered`);
      if (i > 0) assert.equal(start, stages[i - 1].wordRange[1] + 1, `stage ${s.stage} contiguous`);
    });
  });

  test('getStages returns a copy of the array (same objects)', () => {
    const a = getStages();
    a.push({ stage: 99 });
    assert.equal(getStages().length, ROADMAP_STAGES.length);
    assert.equal(getStages()[0], ROADMAP_STAGES[0]);
  });
});

describe('getStage', () => {
  test('number and numeric string', () => {
    assert.equal(getStage(3).stage, 3);
    assert.equal(getStage('3').stage, 3);
    assert.equal(getStage(' 10 ').stage, 10);
  });
  test('invalid → null', () => {
    for (const v of [0, 12, -1, 2.5, '2.5', 'abc', '3abc', '', 'all', null, undefined, NaN, {}, []]) {
      assert.equal(getStage(v), null, `getStage(${String(v)})`);
    }
  });
});

describe('stageOfWord', () => {
  test('range boundaries are inclusive', () => {
    for (const s of ROADMAP_STAGES) {
      assert.equal(stageOfWord(s.wordRange[0]), s.stage);
      assert.equal(stageOfWord(s.wordRange[1]), s.stage);
    }
    assert.equal(stageOfWord('81'), 2);
  });
  test('out of range / invalid → null', () => {
    const last = ROADMAP_STAGES[ROADMAP_STAGES.length - 1].wordRange[1];
    for (const v of [0, last + 1, -5, 1.5, 'x', null, undefined]) {
      assert.equal(stageOfWord(v), null, `stageOfWord(${String(v)})`);
    }
  });
});

describe('wordsInStage', () => {
  const words = [{ id: 90 }, { id: 1 }, { id: 80 }, { id: 81 }, { id: 5 }, { id: 2000 }];

  test('filters by range and keeps input order', () => {
    assert.deepEqual(wordsInStage(words, 1).map(w => w.id), [1, 80, 5]);
    assert.deepEqual(wordsInStage(words, '2').map(w => w.id), [90, 81]);
  });

  test("'all'/null/undefined/invalid → copy of all words", () => {
    for (const v of ['all', null, undefined, 0, 99, 'abc']) {
      const out = wordsInStage(words, v);
      assert.deepEqual(out, words);
      assert.notEqual(out, words);
    }
  });

  test('returns a new array, does not mutate input', () => {
    const copy = [...words];
    const out = wordsInStage(words, 1);
    assert.notEqual(out, words);
    assert.deepEqual(words, copy);
  });

  test('non-array input → []', () => {
    assert.deepEqual(wordsInStage(null, 1), []);
    assert.deepEqual(wordsInStage(undefined, 'all'), []);
  });
});

describe('stageWordCounts', () => {
  test('every stage present, counts by range', () => {
    const counts = stageWordCounts([{ id: 1 }, { id: 2 }, { id: 81 }, { id: 5000 }]);
    assert.ok(counts instanceof Map);
    assert.equal(counts.size, ROADMAP_STAGES.length);
    assert.equal(counts.get(1), 2);
    assert.equal(counts.get(2), 1);
    assert.equal(counts.get(3), 0);
  });

  test('real vocabulary JSON: counts sum to words.length and match wordRange sizes', () => {
    const counts = stageWordCounts(realWords);
    const sum = [...counts.values()].reduce((a, b) => a + b, 0);
    assert.equal(sum, realWords.length);
    for (const s of ROADMAP_STAGES) {
      assert.equal(counts.get(s.stage), wordsInStage(realWords, s.stage).length);
    }
  });
});
