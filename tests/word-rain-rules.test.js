import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeAnswer, longestTypablePrefix, acceptedAnswers, promptOf, hintOf, fillHint, wordPoints, hintWord, speedById } from '../js/engines/word-rain-rules.js';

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
  test('nghĩa dài cắt ở dấu phẩy ngoài ngoặc, không cắt giữa ngoặc', () => {
    assert.equal(promptOf({ meaning_vi: 'gửi (thư, tin nhắn, bưu kiện)' }), 'gửi (thư, tin nhắn, bưu kiện)');
    assert.equal(promptOf({ meaning_vi: 'đồ dùng (bàn, ghế), đồ đạc trong nhà cửa' }), 'đồ dùng (bàn, ghế)');
    assert.equal(promptOf({ meaning_vi: 'xuống tầng dưới, ở tầng dưới' }), 'xuống tầng dưới, ở tầng dưới');
  });
  test('nghĩa trên thẻ của cả bộ 880 từ luôn đủ cặp ngoặc', () => {
    const { words } = JSON.parse(readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8'));
    for (const w of words) {
      const p = promptOf(w);
      assert.equal((p.match(/\(/g) || []).length, (p.match(/\)/g) || []).length, `${w.word}: "${p}"`);
    }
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

describe('longestTypablePrefix: ô gõ chỉ giữ phần còn đúng', () => {
  test('thẻ eat, gõ ear → ea; gõ đúng thì giữ nguyên', () => {
    assert.equal(longestTypablePrefix('ear', ['eat']), 'ea');
    assert.equal(longestTypablePrefix('ea', ['eat']), 'ea');
    assert.equal(longestTypablePrefix('eat', ['eat']), 'eat');
  });
  test('không khớp thẻ nào → rỗng; nhiều thẻ thì khớp thẻ nào cũng được', () => {
    assert.equal(longestTypablePrefix('x', ['eat']), '');
    assert.equal(longestTypablePrefix('car', ['cat', 'carpet']), 'car');
    assert.equal(longestTypablePrefix('cax', ['cat', 'carpet']), 'ca');
  });
  test('dấu cách, hoa thường được bỏ qua khi so; dán cả chuỗi thì cắt về phần đúng', () => {
    assert.equal(longestTypablePrefix('Catch a b', ['catchabus']), 'Catch a b');
    assert.equal(longestTypablePrefix('ea t', ['eat']), 'ea t');
    assert.equal(longestTypablePrefix('eatxyz', ['eat']), 'eat');
    assert.equal(longestTypablePrefix('', ['eat']), '');
  });
});
