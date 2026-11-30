import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { createSpeechQueue, estimateSpeechMs } from '../js/core/speech-queue.js';

function setup() {
  const played = [];
  const timers = [];
  const queue = createSpeechQueue({
    play: (item, done) => played.push({ text: item.text, done }),
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
    clearTimer: t => { if (t) t.cleared = true; },
  });
  const finish = i => played[i].done();
  return { queue, played, timers, finish, texts: () => played.map(p => p.text) };
}

describe('Hàng đợi giọng đọc', () => {
  test('rảnh thì đọc ngay', () => {
    const { queue, texts } = setup();
    queue.say({ text: 'apple' });
    assert.deepEqual(texts(), ['apple']);
    assert.equal(queue.isBusy(), true);
  });

  test('câu mới không cắt câu đang đọc, chờ đọc xong mới tới', () => {
    const { queue, texts, finish } = setup();
    queue.say({ text: 'Excellent!' });
    queue.say({ text: 'banana' });
    assert.deepEqual(texts(), ['Excellent!']);
    finish(0);
    assert.deepEqual(texts(), ['Excellent!', 'banana']);
    finish(1);
    assert.equal(queue.isBusy(), false);
  });

  test('chỉ giữ câu chờ mới nhất', () => {
    const { queue, texts, finish } = setup();
    queue.say({ text: 'one' });
    queue.say({ text: 'two' });
    queue.say({ text: 'three' });
    finish(0);
    assert.deepEqual(texts(), ['one', 'three']);
  });

  test('bấm loa lặp lại cùng từ không xếp thêm lượt', () => {
    const { queue, texts, finish } = setup();
    queue.say({ text: 'cat' });
    queue.say({ text: 'cat' });
    queue.say({ text: 'cat' });
    finish(0);
    assert.deepEqual(texts(), ['cat']);
    assert.equal(queue.isBusy(), false);
  });

  test('done gọi nhiều lần (onend + onerror + hết giờ) chỉ tính một lần', () => {
    const { queue, texts, finish, timers } = setup();
    queue.say({ text: 'a' });
    queue.say({ text: 'b' });
    finish(0);
    finish(0);
    timers[0].fn();
    assert.deepEqual(texts(), ['a', 'b']);
    assert.equal(timers[0].cleared, true);
  });

  test('trình duyệt không báo đọc xong → hết giờ tự chuyển câu', () => {
    const { queue, texts, timers } = setup();
    queue.say({ text: 'dog' });
    queue.say({ text: 'fish' });
    timers[0].fn();
    assert.deepEqual(texts(), ['dog', 'fish']);
  });

  test('thời gian chờ đủ dài cho câu dài và tốc độ chậm', () => {
    assert.ok(estimateSpeechMs('hi', 1) >= 2000);
    assert.ok(estimateSpeechMs('a'.repeat(60), 0.88) > estimateSpeechMs('a'.repeat(60), 1));
  });
});
