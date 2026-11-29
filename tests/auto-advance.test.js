import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_ADVANCE_KEY, AUTO_ADVANCE_MS, SCRAMBLE_SPEECH_MS,
  parseAutoAdvance, autoAdvanceDelay, createAutoAdvancePref
} from '../js/core/practice/auto-advance.js';

const memoryStore = () => {
  const data = new Map();
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data };
};

describe('Tự Chuyển Câu: công tắc', () => {
  test('mặc định bật; chỉ "off" là tắt', () => {
    assert.equal(parseAutoAdvance(null), true);
    assert.equal(parseAutoAdvance('on'), true);
    assert.equal(parseAutoAdvance('x'), true);
    assert.equal(parseAutoAdvance('off'), false);
  });
  test('một công tắc chung: set lưu và báo người nghe', () => {
    const store = memoryStore();
    const pref = createAutoAdvancePref(store);
    const seen = [];
    pref.subscribe(v => seen.push(v));
    pref.set(false);
    assert.equal(store.data.get(AUTO_ADVANCE_KEY), 'off');
    assert.equal(pref.isOn(), false);
    pref.set(true);
    assert.equal(pref.isOn(), true);
    assert.deepEqual(seen, [false, true]);
  });
  test('không có bộ nhớ thì coi như bật, không lỗi', () => {
    const pref = createAutoAdvancePref(null);
    assert.equal(pref.isOn(), true);
    assert.doesNotThrow(() => pref.set(false));
  });
});

describe('Tự Chuyển Câu: thời gian chờ', () => {
  test('Trắc Nghiệm / Sổ từ sai 1 giây, Điền Từ 1,8 giây', () => {
    assert.equal(autoAdvanceDelay('quiz'), 1000);
    assert.equal(autoAdvanceDelay('mistakes'), 1000);
    assert.equal(autoAdvanceDelay('fill-blank'), 1800);
    assert.equal(autoAdvanceDelay('lạ'), AUTO_ADVANCE_MS.quiz);
  });
  test('Ghép Câu: tắt Giọng Đọc thì 1,8 giây; bật thì chờ theo độ dài câu, trong khoảng min..max', () => {
    assert.equal(autoAdvanceDelay('scramble', { voiceOn: false, sentence: 'a b c d e f g h i j' }), AUTO_ADVANCE_MS.scramble);
    assert.equal(autoAdvanceDelay('scramble', { voiceOn: true, sentence: 'I am' }), SCRAMBLE_SPEECH_MS.min);
    const mid = autoAdvanceDelay('scramble', { voiceOn: true, sentence: 'We can go cycling in the park after school' });
    assert.ok(mid > SCRAMBLE_SPEECH_MS.min && mid <= SCRAMBLE_SPEECH_MS.max);
    const long = autoAdvanceDelay('scramble', { voiceOn: true, sentence: 'w '.repeat(40) });
    assert.equal(long, SCRAMBLE_SPEECH_MS.max);
  });
});
