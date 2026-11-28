import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeAnswer, acceptedAnswers, promptOf, hintOf } from '../js/engines/word-rain-rules.js';

describe('normalizeAnswer', () => {
  test('bỏ hoa/thường, dấu cách, gạch nối, dấu chấm, nháy, dấu thanh', () => {
    assert.equal(normalizeAnswer('How Often'), 'howoften');
    assert.equal(normalizeAnswer('no-one'), normalizeAnswer('no one'));
    assert.equal(normalizeAnswer('a.m.'), 'am');
    assert.equal(normalizeAnswer('o’clock'), normalizeAnswer("o'clock"));
    assert.equal(normalizeAnswer('café'), 'cafe');
  });
});

describe('acceptedAnswers', () => {
  const has = (word, typed) => acceptedAnswers(word).includes(normalizeAnswer(typed));

  test('phần trong ngoặc là tuỳ chọn', () => {
    assert.ok(has('blond(e)', 'blond'));
    assert.ok(has('blond(e)', 'blonde'));
    assert.ok(has('catch (a bus)', 'catch'));
    assert.ok(has('have (got) to', 'have got to'));
    assert.ok(has('have (got) to', 'have to'));
  });

  test('dấu / là các cách viết thay thế', () => {
    assert.ok(has('leaf/leaves', 'leaves'));
    assert.ok(has('city/town center', 'town center'));
    assert.ok(has('city/town center', 'city center'));
    assert.ok(!has('city/town center', 'city'));
  });

  test('từ mẫu "as ... as" bị loại khỏi game', () => {
    assert.deepEqual(acceptedAnswers('as ... as'), []);
  });

  test('mọi từ trong bộ 880 từ (trừ mẫu "...") đều gõ được', () => {
    const { words } = JSON.parse(readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8'));
    const playable = words.filter(w => !w.word.includes('...'));
    for (const w of playable) {
      assert.ok(acceptedAnswers(w.word).length > 0, w.word);
      assert.ok(promptOf(w).length > 0, `thiếu nghĩa: ${w.word}`);
    }
  });
});

describe('promptOf / hintOf', () => {
  test('lấy vế nghĩa đầu tiên', () => {
    assert.equal(promptOf({ meaning_vi: 'cơn mưa; trời mưa' }), 'cơn mưa');
  });
  test('gợi ý giữ chữ cái đầu và dấu cách', () => {
    assert.equal(hintOf('shark'), 's _ _ _ _');
    assert.equal(hintOf('how often'), 'h _ _   _ _ _ _ _');
    assert.equal(hintOf('blond(e)'), 'b _ _ _ _');
  });
});
