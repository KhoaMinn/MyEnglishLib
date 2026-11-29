import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { sfx, comboNotes, STREAK_MILESTONE, KEY_NOTES, HAPTIC } from '../js/shared/sfx.js';

/** Ghi lại các nốt sfx sẽ phát (không cần Web Audio) */
function capture(fn) {
  const notes = [];
  const orig = sfx.tone;
  sfx.tone = (freq, opts = {}) => notes.push({ freq, at: opts.at || 0 });
  try { fn(); } finally { sfx.tone = orig; }
  return notes.sort((a, b) => a.at - b.at).map(n => n.freq);
}

describe('tiếng "ting" theo combo', () => {
  test('mỗi combo cao hơn combo trước, nốt đầu nối đúng nốt cuối của combo trước', () => {
    for (let c = 1; c < 9; c++) {
      const [a, b] = comboNotes(c);
      const [nextA, nextB] = comboNotes(c + 1);
      assert.ok(b > a, `combo ${c}: nốt sau phải cao hơn`);
      assert.ok(nextA > a && nextB > b, `combo ${c + 1} phải cao hơn combo ${c}`);
      assert.equal(nextA, b, `combo ${c + 1} bắt đầu đúng chỗ combo ${c} dừng`);
    }
  });

  test('hết thang thì giữ cao độ, không quay về thấp', () => {
    const top = comboNotes(50);
    for (let c = 10; c < 50; c++) assert.ok(comboNotes(c)[0] <= top[0]);
    assert.deepEqual(comboNotes(0), comboNotes(1));
  });

  test('tiếng mốc là quãng tám của nốt cuối combo đó (cùng tên nốt, không thành giai điệu riêng)', () => {
    for (const c of [STREAK_MILESTONE, STREAK_MILESTONE * 2]) {
      const top = comboNotes(c)[1];
      const notes = capture(() => sfx.milestone(c));
      assert.ok(notes.length > 0);
      notes.forEach(f => assert.ok(Math.abs(Math.log2(f / top) - Math.round(Math.log2(f / top))) < 1e-9));
    }
  });

  test('answer(): đúng phát thang theo chuỗi, mốc 5 có thêm tiếng lấp lánh; sai không phát "ting"', () => {
    assert.deepEqual(capture(() => sfx.answer(true, 3)), comboNotes(3));
    assert.equal(capture(() => sfx.answer(true, STREAK_MILESTONE)).length, 4);
    const wrong = capture(() => sfx.answer(false, 3));
    assert.equal(wrong.length, 2);
    assert.ok(wrong[1] < wrong[0], 'tiếng sai đi xuống');
    wrong.forEach(f => assert.ok(f < comboNotes(1)[0], 'tiếng sai thấp hơn mọi tiếng "ting"'));
  });

  test('gõ phím luôn là một nốt trong thang ngũ cung (kèm bồi âm quãng tám)', () => {
    for (let i = 0; i < 20; i++) {
      const [f, overtone] = capture(() => sfx.key());
      assert.ok(KEY_NOTES.includes(f));
      assert.equal(overtone, f * 2);
    }
  });

  test('tích tắc: 3 giây cuối cao hơn tiếng thường', () => {
    const [normal] = capture(() => sfx.tick(false));
    const [urgent] = capture(() => sfx.tick(true));
    assert.ok(urgent > normal);
  });
});

describe('rung (buzz)', () => {
  test('trả lời đúng rung một nhịp, sai rung hai nhịp; không có navigator.vibrate thì im lặng', () => {
    const calls = [];
    const nav = globalThis.navigator;
    const had = nav && Object.prototype.hasOwnProperty.call(nav, 'vibrate');
    const orig = nav?.vibrate;
    const origTone = sfx.tone; sfx.tone = () => {};
    try {
      assert.doesNotThrow(() => sfx.answer(true, 1));
      if (!nav) return;
      Object.defineProperty(nav, 'vibrate', { value: (p) => { calls.push(p); return true; }, configurable: true, writable: true });
      sfx.answer(true, 1);
      sfx.answer(false, 1);
      assert.deepEqual(calls, [HAPTIC.correct, HAPTIC.wrong]);
    } finally {
      sfx.tone = origTone;
      if (nav) { if (had) nav.vibrate = orig; else delete nav.vibrate; }
    }
  });
});
