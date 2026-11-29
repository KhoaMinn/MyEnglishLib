import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ANSWER_TAP_GUARD_MS, createTapGuard } from '../js/core/practice/tap-guard.js';

const clock = (t = 1000) => ({ now: () => t, tick: (ms) => { t += ms; } });
const real = { isTrusted: true };
const synthetic = { isTrusted: false };

describe('Tap guard: chạm đúp không trả lời hộ câu vừa hiện', () => {
  test('chưa arm thì không chặn gì', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    assert.equal(guard.blocks(real), false);
  });

  test('chạm thật ngay sau khi câu hiện bị bỏ qua, hết cửa sổ thì nhận', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    guard.arm();
    assert.equal(guard.blocks(real), true);
    c.tick(ANSWER_TAP_GUARD_MS - 1);
    assert.equal(guard.blocks(real), true);
    c.tick(1);
    assert.equal(guard.blocks(real), false);
  });

  test('click giả lập (el.click(), test) không bao giờ bị chặn', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    guard.arm();
    assert.equal(guard.blocks(synthetic), false);
  });

  test('arm lại thì cửa sổ tính lại từ đầu; reset bỏ chặn', () => {
    const c = clock();
    const guard = createTapGuard({ ms: 100, now: c.now });
    guard.arm();
    c.tick(90);
    guard.arm();
    c.tick(50);
    assert.equal(guard.blocks(real), true);
    guard.reset();
    assert.equal(guard.blocks(real), false);
  });

  test('không có event thì coi như chạm thật', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    guard.arm();
    assert.equal(guard.blocks(), true);
  });
});
