import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { MOTION_PREF_KEY, parseMotionPref, createMotionPref } from '../js/core/motion/motion-pref.js';

const memoryStore = () => {
  const data = new Map();
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data };
};

describe('Chuyển Động Mượt', () => {
  test('mặc định bật; chỉ "off" là tắt', () => {
    assert.equal(parseMotionPref(null), true);
    assert.equal(parseMotionPref('on'), true);
    assert.equal(parseMotionPref('rác'), true);
    assert.equal(parseMotionPref('off'), false);
  });

  test('set lưu "on"/"off" và báo cho người nghe', () => {
    const store = memoryStore();
    const pref = createMotionPref(store);
    const seen = [];
    const off = pref.subscribe(v => seen.push(v));
    assert.equal(pref.isOn(), true);
    pref.set(false);
    assert.equal(store.data.get(MOTION_PREF_KEY), 'off');
    assert.equal(pref.isOn(), false);
    pref.set(true);
    assert.equal(pref.isOn(), true);
    off();
    pref.set(false);
    assert.deepEqual(seen, [false, true]);
  });

  test('không có bộ nhớ (chế độ riêng tư) vẫn chạy, coi như bật', () => {
    const pref = createMotionPref(null);
    assert.equal(pref.isOn(), true);
    assert.doesNotThrow(() => pref.set(false));
    const broken = createMotionPref({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    assert.equal(broken.isOn(), true);
    assert.doesNotThrow(() => broken.set(false));
  });
});
