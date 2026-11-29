import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { normalizeSearch, searchWords } from '../js/core/word-search.js';

const raw = JSON.parse(fs.readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8'));
const VOCAB = Array.isArray(raw) ? raw : (raw.words || raw.vocabulary || Object.values(raw)[0]);
const words = (q) => searchWords(VOCAB, q).map(w => w.word);

describe('normalizeSearch', () => {
  test('bỏ dấu, đ → d, chữ thường, gộp khoảng trắng', () => {
    assert.equal(normalizeSearch('  Sân   BAY '), 'san bay');
    assert.equal(normalizeSearch('Đường đi'), 'duong di');
    assert.equal(normalizeSearch('màu vàng hoe'), 'mau vang hoe');
    assert.equal(normalizeSearch(null), '');
  });
});

describe('searchWords: tìm không phân biệt dấu', () => {
  test('"san bay" tìm được sân bay (airport)', () => {
    assert.ok(words('san bay').includes('airport'));
  });
  test('"mau" tìm được cả màu và mau lẹ', () => {
    const got = words('mau');
    for (const w of ['quick', 'blond(e)', 'silver', 'dark']) assert.ok(got.includes(w), `thiếu ${w}`);
  });
  test('gõ đúng dấu "màu" thì từ có "màu" lên trước "mau lẹ"', () => {
    const got = words('màu');
    assert.ok(got.indexOf('silver') < got.indexOf('quick'));
  });
  test('chuỗi rỗng trả lại nguyên danh sách', () => {
    assert.equal(searchWords(VOCAB, '  ').length, VOCAB.length);
  });
});

describe('searchWords: chủ đề không khớp theo chuỗi con', () => {
  test('"cat" không kéo chủ đề "Communication" vào', () => {
    const got = searchWords(VOCAB, 'cat');
    assert.ok(got.length > 0 && got.length < 35, `"cat" ra ${got.length} từ`);
    assert.equal(got[0].word, 'catch (a bus)');            // khớp đúng chữ trước
    assert.ok(got.some(w => w.word === 'cut'));            // "cắt" khi bỏ dấu
    for (const w of got) {
      const hay = normalizeSearch(`${w.word} ${w.meaning_vi}`);
      assert.ok(hay.includes('cat'), `${w.word} (${w.topic}) không chứa "cat"`);
    }
  });
  test('chủ đề vẫn khớp khi gõ đầu một chữ của tên chủ đề, và xếp sau từ/nghĩa', () => {
    const list = [
      { word: 'apple', meaning_vi: 'quả táo', topic: 'Food & drink' },
      { word: 'seafood', meaning_vi: 'hải sản', topic: 'Animals' },
      { word: 'pen', meaning_vi: 'bút', topic: 'School' }
    ];
    assert.deepEqual(searchWords(list, 'food').map(w => w.word), ['seafood', 'apple']);
    assert.deepEqual(searchWords(list, 'ood').map(w => w.word), ['seafood']);
  });
});

describe('searchWords: xếp hạng', () => {
  const list = [
    { word: 'education', meaning_vi: 'giáo dục' },
    { word: 'category', meaning_vi: 'loại' },
    { word: 'cat', meaning_vi: 'con mèo' }
  ];
  test('trùng từ → đầu từ → chuỗi con', () => {
    assert.deepEqual(searchWords(list, 'cat').map(w => w.word), ['cat', 'category', 'education']);
  });
  test('trùng một nghĩa đứng trước chuỗi con trong từ', () => {
    const l = [{ word: 'bluetooth', meaning_vi: 'công nghệ' }, { word: 'blue', meaning_vi: 'xanh, xanh dương' }, { word: 'green', meaning_vi: 'xanh lá' }];
    assert.deepEqual(searchWords(l, 'xanh').map(w => w.word), ['blue', 'green']);
  });
});
