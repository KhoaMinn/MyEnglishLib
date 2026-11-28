import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeAnswer, acceptedAnswers, promptOf, hintOf, fillHint, wordPoints, hintWord, speedById } from '../js/engines/word-rain-rules.js';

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
      // cách viết trên gợi ý (cũng là chữ được phát âm) phải là một đáp án hợp lệ
      const shown = normalizeAnswer(hintWord(w.word));
      assert.ok(acceptedAnswers(w.word).includes(shown), `gợi ý không khớp đáp án: ${w.word}`);
      assert.ok(!fillHint(w.word, shown).rest.includes('_'), `gõ đủ mà gợi ý chưa lấp đầy: ${w.word}`);
    }
  });

  test('gợi ý dùng cách viết đầu tiên của từng chữ', () => {
    assert.equal(hintWord('city/town center'), 'city center');
    assert.equal(hintWord('catch (a bus)'), 'catch');
    assert.equal(hintWord('leaf/leaves'), 'leaf');
  });
});

describe('wordPoints', () => {
  test('từ dài nhiều điểm hơn: (5 + số chữ cái) × combo', () => {
    assert.equal(wordPoints('go', 1), 7);
    assert.equal(wordPoints('supermarket', 1), 16);
    assert.equal(wordPoints('how often', 2), (5 + 8) * 2);
    assert.equal(wordPoints('blond(e)', 1), 10);
  });
  test('hệ số tốc độ: chậm ít điểm hơn, nhanh nhiều điểm hơn', () => {
    assert.equal(wordPoints('supermarket', 1, speedById('slow').points), 13);
    assert.equal(wordPoints('supermarket', 1, speedById('normal').points), 16);
    assert.equal(wordPoints('supermarket', 1, speedById('fast').points), 20);
    assert.equal(speedById('khong-co').id, 'normal');
    assert.ok(speedById('slow').fall > speedById('normal').fall && speedById('normal').fall > speedById('fast').fall);
  });
  test('combo tối đa x5', () => {
    assert.equal(wordPoints('go', 9), 7 * 5);
    assert.equal(wordPoints('go', 0), 7);
  });
});

describe('promptOf / hintOf', () => {
  test('lấy vế nghĩa đầu tiên', () => {
    assert.equal(promptOf({ meaning_vi: 'cơn mưa; trời mưa' }), 'cơn mưa');
  });
  test('gợi ý giữ chữ cái đầu và dấu cách', () => {
    assert.equal(hintOf('shark'), 's _ _ _ _');
    assert.equal(hintOf('how often'), 'h _ _   o _ _ _ _');
    assert.equal(hintOf('no-one'), 'n _ - o _ _');
  });
  test('chữ đã gõ hiện vào gợi ý', () => {
    assert.deepEqual(fillHint('desert', 'des'), { done: 'd e s', rest: ' _ _ _' });
    assert.deepEqual(fillHint('desert', 'desert'), { done: 'd e s e r t', rest: '' });
    assert.equal(hintOf('how often', 'howo'), 'h o w   o _ _ _ _');
    assert.equal(hintOf('blond(e)', 'bl'), 'b l _ _ _');
  });
  test('gõ sai hoặc theo cách viết khác thì không lộ thêm chữ', () => {
    assert.deepEqual(fillHint('desert', 'dx'), { done: '', rest: 'd _ _ _ _ _' });
    assert.equal(hintOf('leaf/leaves', 'leav'), 'l _ _ _');
    assert.equal(hintOf('blond(e)'), 'b _ _ _ _');
  });
});
