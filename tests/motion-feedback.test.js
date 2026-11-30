import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  STREAK_WARM, STREAK_HOT, MAX_BURST_PARTICLES, answerBurst, springLinear, countValue
} from '../js/core/motion/feedback.js';

describe('answerBurst: Hạt mạnh dần theo chuỗi đúng', () => {
  test('ba mức theo STREAK_WARM / STREAK_HOT', () => {
    assert.equal(answerBurst(1).level, 1);
    assert.equal(answerBurst(STREAK_WARM - 1).level, 1);
    assert.equal(answerBurst(STREAK_WARM).level, 2);
    assert.equal(answerBurst(STREAK_HOT - 1).level, 2);
    assert.equal(answerBurst(STREAK_HOT).level, 3);
    assert.equal(answerBurst(40).level, 3);
  });
  test('mức cao hơn thì nhiều hạt hơn, bay xa hơn; sao từ mức 2, sóng chỉ ở mức 3', () => {
    const [a, b, c] = [answerBurst(1), answerBurst(STREAK_WARM), answerBurst(STREAK_HOT)];
    assert.ok(a.count < b.count && b.count < c.count);
    assert.ok(a.distance < b.distance && b.distance < c.distance);
    assert.deepEqual([a.stars, b.stars, c.stars], [false, true, true]);
    assert.deepEqual([a.wave, b.wave, c.wave], [false, false, true]);
    assert.equal(c.count, MAX_BURST_PARTICLES);
  });
  test('không bao giờ vượt MAX_BURST_PARTICLES', () => {
    for (const s of [1, 3, 5, 99]) assert.ok(answerBurst(s).count <= MAX_BURST_PARTICLES);
  });
  test('chuỗi lạ (0, âm, NaN) coi như chuỗi 1; màu là tên token CSS', () => {
    for (const s of [0, -3, NaN, undefined]) assert.equal(answerBurst(s).level, 1);
    assert.ok(answerBurst(9).colors.every(c => c.startsWith('--')));
  });
});

describe('springLinear', () => {
  test('bắt đầu 0, kết thúc 1, có vọt quá 1 (nảy)', () => {
    const s = springLinear({ stiffness: 190, damping: 13 });
    const pts = s.slice('linear('.length, -1).split(', ').map(Number);
    assert.equal(pts[0], 0);
    assert.equal(pts[pts.length - 1], 1);
    assert.ok(Math.max(...pts) > 1.05);
  });
  test('lò xo không dao động thì báo lỗi', () => {
    assert.throws(() => springLinear({ stiffness: 100, damping: 40 }), RangeError);
  });
});

describe('countValue: số đếm lên (điểm HUD, điểm màn kết quả)', () => {
  test('khung hình đầu có thể tới trước mốc bắt đầu: không ra số âm hay lùi dưới giá trị cũ', () => {
    assert.equal(countValue(0, 100, -16, 450), 0);
    assert.equal(countValue(40, 100, -5, 450), 40);
  });
  test('quá thời lượng thì đứng ở giá trị cuối', () => {
    assert.equal(countValue(0, 100, 450, 450), 100);
    assert.equal(countValue(0, 100, 9999, 450), 100);
  });
  test('tăng dần, không vượt đích', () => {
    let prev = 0;
    for (let t = 0; t <= 450; t += 15) {
      const v = countValue(0, 100, t, 450);
      assert.ok(v >= prev && v <= 100, `t=${t} v=${v}`);
      prev = v;
    }
  });
  test('thời lượng 0 → ra ngay giá trị cuối', () => {
    assert.equal(countValue(5, 9, 0, 0), 9);
  });
});
