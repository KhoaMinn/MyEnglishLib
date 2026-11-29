import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { gameResultHtml, missedWordItem } from '../js/components/game-result.js';

describe('missedWordItem', () => {
  test('lấy từ, từ loại tiếng Việt, nghĩa đầy đủ và chữ để đọc', () => {
    assert.deepEqual(
      missedWordItem({ id: 7, word: 'library', part_of_speech: { vi: 'danh từ' }, meaning_vi: 'thư viện' }),
      { wordId: 7, word: 'library', pos: 'danh từ', meaning: 'thư viện', speakText: 'library' }
    );
    assert.deepEqual(missedWordItem({ id: 1, word: 'go' }), { wordId: 1, word: 'go', pos: '', meaning: '', speakText: 'go' });
  });
});

const words = (n) => Array.from({ length: n }, (_, i) => ({ word: `word${i}`, pos: 'danh từ', meaning: `nghĩa ${i}`, speakText: `word${i}` }));
const count = (html, re) => (html.match(re) || []).length;

describe('gameResultHtml', () => {
  test('thứ tự cố định: nhãn → điểm → đơn vị → kỷ lục → số liệu → ô riêng → danh sách → nút', () => {
    const html = gameResultHtml({
      label: 'Hết Giờ', score: 860, unit: 'điểm', record: true,
      stats: [{ value: 38, label: 'cặp đúng' }],
      missed: { title: 'Ghép sai (2)', note: 'đã lưu vào Sổ từ sai', items: words(2) },
      primary: { label: 'Chơi Lại' }, secondary: [{ label: 'Thiết Lập Bài Mới' }]
    });
    const order = ['gr-label', 'gr-score', 'gr-unit', 'record-badge', 'gr-stats', 'gr-slot', 'rs-list', 'rs-actions'].map(c => html.indexOf(c));
    assert.ok(order.every(i => i > 0), 'đủ các phần');
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.match(html, /<div class="record-badge" data-gr="record" hidden><\/div>/);
  });

  test('kỷ lục điền sẵn (Chơi Chung) và kỷ lục mới', () => {
    assert.match(gameResultHtml({ score: 1, record: { text: 'Kỷ lục đội: 2300' } }), /<div class="record-badge" data-gr="record">Kỷ lục đội: 2300<\/div>/);
    assert.match(gameResultHtml({ score: 1, record: { text: 'Kỷ lục đội mới!', isNew: true } }), /class="record-badge is-new"/);
    assert.doesNotMatch(gameResultHtml({ score: 1 }), /record-badge/);
  });

  test('không nhãn (Sổ từ sai) thì không vẽ nhãn; điểm luôn là số nguyên không âm', () => {
    const html = gameResultHtml({ score: -3.7 });
    assert.doesNotMatch(html, /gr-label/);
    assert.match(html, /data-gr="score">0</);
  });

  test('nút: 1 chính + tối đa 2 phụ; 1 phụ thì rộng hết hàng', () => {
    const three = gameResultHtml({ score: 1, primary: { label: 'A' }, secondary: [{ label: 'B' }, { label: 'C' }, { label: 'D' }] });
    assert.equal(count(three, /btn-3d-primary/g), 1);
    assert.equal(count(three, /btn-3d-secondary/g), 2);
    assert.doesNotMatch(three, />D</);
    assert.match(gameResultHtml({ score: 1, primary: { label: 'A' }, secondary: [{ label: 'B' }] }), /rs-secondary single/);
  });

  test('danh sách từ dùng chung với màn kết quả bài luyện: quá 5 từ thì "Xem Thêm N Từ"', () => {
    const html = gameResultHtml({ score: 1, missed: { title: 'Từ bị lỡ (7)', note: 'đã lưu vào Sổ từ sai', items: words(7) } });
    assert.equal(count(html, /class="rs-row"/g), 7);
    assert.equal(count(html, /class="rs-row" hidden/g), 2);
    assert.match(html, /Xem Thêm 2 Từ/);
    assert.match(html, /<p class="rs-list-title">Từ bị lỡ \(7\) <span>đã lưu vào Sổ từ sai<\/span><\/p>/);
    assert.doesNotMatch(gameResultHtml({ score: 1, missed: { title: 'x', items: [] } }), /rs-list/);
  });

  test('chữ do người dùng/dữ liệu được escape', () => {
    const html = gameResultHtml({ score: 1, label: '<b>', stats: [{ value: '<i>', label: '&' }] });
    assert.match(html, /&lt;b&gt;/);
    assert.match(html, /&lt;i&gt;/);
    assert.doesNotMatch(html, /<b>|<i>/);
  });
});
