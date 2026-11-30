import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { scoreBoardView, scoreBoardTitle, SCORE_BOARD_LIMIT } from '../js/core/game-score-board.js';

const top = (n) => Array.from({ length: n }, (_, i) => ({
  uid: `u${i + 1}`, displayName: `Người ${i + 1}`, photoURL: '', score: 1000 - i * 10
}));
const me = { uid: 'me', displayName: 'Khoa', photoURL: 'https://x/p.png' };

describe('scoreBoardView', () => {
  test('chưa có ai: bảng trống, khách được mời đăng nhập', () => {
    const v = scoreBoardView({ top: [], player: null });
    assert.equal(v.empty, true);
    assert.deepEqual(v.rows, []);
    assert.equal(v.self, null);
    assert.equal(v.showLogin, true);
  });

  test('hạng bắt đầu từ 1, huy chương chỉ cho top 3', () => {
    const v = scoreBoardView({ top: top(5), player: me });
    assert.deepEqual(v.rows.map(r => r.pos), [1, 2, 3, 4, 5]);
    assert.deepEqual(v.rows.map(r => r.medal), [1, 2, 3, 0, 0]);
    assert.equal(v.showLogin, false);
  });

  test(`cắt còn ${SCORE_BOARD_LIMIT} hàng`, () => {
    assert.equal(scoreBoardView({ top: top(15) }).rows.length, SCORE_BOARD_LIMIT);
    assert.equal(scoreBoardView({ top: top(15), limit: 5 }).rows.length, 5);
  });

  test('người chơi trong top: tô hàng đó, không có hàng riêng', () => {
    const list = top(5);
    list[2] = { ...list[2], uid: 'me' };
    const v = scoreBoardView({ top: list, player: me, best: 980, rankInfo: { rank: 3 } });
    assert.deepEqual(v.rows.map(r => r.isMe), [false, false, true, false, false]);
    assert.equal(v.self, null);
  });

  test('người chơi ngoài top: hàng riêng mang đúng hạng và kỷ lục', () => {
    const v = scoreBoardView({ top: top(10), player: me, best: 420, rankInfo: { rank: 27 } });
    assert.ok(v.rows.every(r => !r.isMe));
    assert.deepEqual(
      { pos: v.self.pos, medal: v.self.medal, name: v.self.name, score: v.self.score, isMe: v.self.isMe, photoURL: v.self.photoURL },
      { pos: 27, medal: 0, name: 'Khoa', score: 420, isMe: true, photoURL: 'https://x/p.png' }
    );
  });

  test('ngoài top nhưng chưa có điểm hoặc chưa biết hạng: không có hàng riêng', () => {
    assert.equal(scoreBoardView({ top: top(3), player: me, best: 0, rankInfo: { rank: 4 } }).self, null);
    assert.equal(scoreBoardView({ top: top(3), player: me, best: 50, rankInfo: null }).self, null);
  });

  test('khách: không bao giờ có hàng "của bạn"', () => {
    const v = scoreBoardView({ top: top(3), player: null, best: 500, rankInfo: { rank: 2 } });
    assert.equal(v.self, null);
    assert.ok(v.rows.every(r => !r.isMe));
  });

  test('thiếu tên/điểm: dùng tên mặc định, điểm 0', () => {
    const [r] = scoreBoardView({ top: [{ uid: 'a', displayName: '  ', score: 'x' }] }).rows;
    assert.equal(r.name, 'Học viên');
    assert.equal(r.score, 0);
  });
});

describe('scoreBoardTitle', () => {
  test('ghép tên game và chế độ, bỏ phần rỗng', () => {
    assert.deepEqual(scoreBoardTitle('Mưa Từ'), { main: 'Bảng Xếp Hạng', sub: 'Mưa Từ' });
    assert.deepEqual(scoreBoardTitle('Ghép Cặp', 'Thẻ Loa'), { main: 'Bảng Xếp Hạng', sub: 'Ghép Cặp · Thẻ Loa' });
    assert.deepEqual(scoreBoardTitle('Ghép Cặp', ''), { main: 'Bảng Xếp Hạng', sub: 'Ghép Cặp' });
  });
});
