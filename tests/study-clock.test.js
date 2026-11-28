import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createStudyClock } from '../js/core/study-clock.js';

const ON = { visible: true, focused: true };

function setup(opts) {
  let t = 1_000_000;
  const clock = createStudyClock({ now: () => t, ...opts });
  return { clock, advance: (ms) => { t += ms; } };
}

test('first tick adds nothing; later ticks add the elapsed time', () => {
  const { clock, advance } = setup();
  assert.equal(clock.tick(ON), 0);
  advance(1000);
  assert.equal(clock.tick(ON), 1000);
  advance(1300);
  assert.equal(clock.tick(ON), 1300);
  assert.equal(clock.drain(), 2);
});

test('hidden or unfocused time is not counted', () => {
  const { clock, advance } = setup();
  clock.tick(ON);
  advance(1000);
  assert.equal(clock.tick({ visible: false, focused: true }), 0);
  advance(1000);
  assert.equal(clock.tick({ visible: true, focused: false }), 0);
  advance(1000);
  assert.equal(clock.tick(ON), 1000); // chỉ khoảng sau tick trước, không bù phần đã ẩn
  assert.equal(clock.drain(), 1);
});

test('counting stops once the last activity is older than idleMs', () => {
  const { clock, advance } = setup({ idleMs: 10_000, maxGapMs: 5000 });
  clock.tick(ON);
  for (let i = 0; i < 20; i++) { advance(1000); clock.tick(ON); }
  assert.equal(clock.drain(), 10); // 20s trôi qua nhưng chỉ 10s đầu còn trong cửa sổ idle

  clock.activity();
  advance(1000);
  assert.equal(clock.tick(ON), 1000); // thao tác lại -> đếm tiếp
});

test('idle deadline falling inside a tick only counts up to the deadline', () => {
  const { clock, advance } = setup({ idleMs: 10_000, maxGapMs: 5000 });
  clock.tick(ON);
  for (let i = 0; i < 8; i++) { advance(1000); clock.tick(ON); } // 8s
  advance(4000);                                                  // deadline còn 2s
  assert.equal(clock.tick(ON), 2000);
  assert.equal(clock.drain(), 10);
});

test('a gap larger than maxGapMs counts at most maxGapMs', () => {
  const { clock, advance } = setup({ idleMs: 600_000, maxGapMs: 5000 });
  clock.tick(ON);
  advance(30_000); // máy ngủ / main thread treo
  assert.equal(clock.tick(ON), 5000);
  assert.equal(clock.drain(), 5);
});

test('drain returns whole seconds and keeps the remainder', () => {
  const { clock, advance } = setup();
  clock.tick(ON);
  advance(1500);
  clock.tick(ON);
  assert.equal(clock.peekSeconds(), 1);
  assert.equal(clock.drain(), 1);
  assert.equal(clock.drain(), 0);
  advance(600);
  clock.tick(ON);
  assert.equal(clock.drain(), 1); // 500 + 600 = 1100ms
  advance(900);
  clock.tick(ON);
  assert.equal(clock.drain(), 1); // 100 + 900 = 1000ms
  assert.equal(clock.drain(), 0);
});

test('reset discards pending time and restarts the tick baseline', () => {
  const { clock, advance } = setup();
  clock.tick(ON);
  advance(3000);
  clock.tick(ON);
  clock.reset();
  assert.equal(clock.drain(), 0);
  advance(2000);
  assert.equal(clock.tick(ON), 0); // tick đầu sau reset chỉ đặt mốc
  advance(1000);
  assert.equal(clock.tick(ON), 1000);
});

test('reset counts as activity (idle window restarts)', () => {
  const { clock, advance } = setup({ idleMs: 5000, maxGapMs: 5000 });
  clock.tick(ON);
  advance(60_000);
  clock.reset();
  clock.tick(ON);
  advance(1000);
  assert.equal(clock.tick(ON), 1000);
});
