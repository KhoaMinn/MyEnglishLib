import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  STREAK_WARM, STREAK_HOT, MAX_BURST_PARTICLES, CELEBRATION_PIECES, LOW_END_CORES,
  isLowEndDevice, scaleForDevice, answerBurst, celebrationPieces, springLinear
} from '../js/core/motion/feedback.js';

describe('máy yếu', () => {
  test('isLowEndDevice: ≤ LOW_END_CORES nhân là máy yếu; không biết số nhân thì coi là máy thường', () => {
    assert.equal(isLowEndDevice(LOW_END_CORES), true);
    assert.equal(isLowEndDevice(2), true);
    assert.equal(isLowEndDevice(LOW_END_CORES + 1), false);
    assert.equal(isLowEndDevice(undefined), false);
    assert.equal(isLowEndDevice(0), false);
  });
  test('scaleForDevice: máy yếu giảm một nửa, không về 0 nếu ban đầu có hạt', () => {
    assert.equal(scaleForDevice(24, false), 24);
    assert.equal(scaleForDevice(24, true), 12);
    assert.equal(scaleForDevice(1, true), 1);
    assert.equal(scaleForDevice(0, true), 0);
  });
});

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
  test('không bao giờ vượt MAX_BURST_PARTICLES; máy yếu giảm một nửa', () => {
    for (const s of [1, 3, 5, 99]) assert.ok(answerBurst(s).count <= MAX_BURST_PARTICLES);
    assert.equal(answerBurst(STREAK_HOT, { lowEnd: true }).count, MAX_BURST_PARTICLES / 2);
  });
  test('chuỗi lạ (0, âm, NaN) coi như chuỗi 1; màu là tên token CSS', () => {
    for (const s of [0, -3, NaN, undefined]) assert.equal(answerBurst(s).level, 1);
    assert.ok(answerBurst(9).colors.every(c => c.startsWith('--')));
  });
});

describe('celebrationPieces', () => {
  test('mặc định CELEBRATION_PIECES, máy yếu một nửa', () => {
    assert.equal(celebrationPieces(), CELEBRATION_PIECES);
    assert.equal(celebrationPieces({ lowEnd: true }), CELEBRATION_PIECES / 2);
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
