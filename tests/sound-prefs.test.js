import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSoundPrefs, parseSoundPrefs, SOUND_PREFS_KEY, LEGACY_WORDRAIN_SOUND_KEY, DEFAULT_SOUND_PREFS
} from '../js/core/sound-prefs.js';

function memoryStore(init = {}) {
  const data = new Map(Object.entries(init));
  return { data, getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

describe('cài đặt âm thanh', () => {
  test('mặc định bật cả âm hiệu ứng lẫn giọng đọc', () => {
    assert.deepEqual(createSoundPrefs(memoryStore()).get(), DEFAULT_SOUND_PREFS);
    assert.deepEqual(createSoundPrefs(null).get(), DEFAULT_SOUND_PREFS);
  });

  test('tắt/bật từng công tắc, lưu lại và báo người nghe', () => {
    const store = memoryStore();
    const prefs = createSoundPrefs(store);
    const heard = [];
    const off = prefs.subscribe(p => heard.push(p));
    prefs.set('voice', false);
    assert.equal(prefs.isOn('voice'), false);
    assert.equal(prefs.isOn('effects'), true);
    assert.deepEqual(JSON.parse(store.data.get(SOUND_PREFS_KEY)), { effects: true, voice: false });
    off();
    prefs.set('effects', false);
    assert.equal(heard.length, 1);
    // bản khác đọc cùng store (vd. tab khác) thấy ngay
    assert.deepEqual(createSoundPrefs(store).get(), { effects: false, voice: false });
  });

  test('chuyển cài đặt cũ của Mưa Từ: đã tắt tiếng thì tắt âm hiệu ứng', () => {
    const prefs = createSoundPrefs(memoryStore({ [LEGACY_WORDRAIN_SOUND_KEY]: 'off' }));
    assert.deepEqual(prefs.get(), { effects: false, voice: true });
    prefs.set('voice', true);
    assert.equal(prefs.isOn('effects'), false);   // vẫn giữ sau khi ghi khoá mới
  });

  test('khoá mới thắng khoá cũ; dữ liệu hỏng về mặc định', () => {
    assert.deepEqual(parseSoundPrefs('{"effects":true}', 'off'), { effects: true, voice: true });
    assert.deepEqual(parseSoundPrefs('không phải json'), DEFAULT_SOUND_PREFS);
    assert.deepEqual(parseSoundPrefs('{"effects":"no","voice":false}'), { effects: true, voice: false });
  });

  test('tên công tắc lạ → lỗi; store hỏng không làm vỡ', () => {
    assert.throws(() => createSoundPrefs(memoryStore()).set('music', true));
    const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    const prefs = createSoundPrefs(broken);
    assert.deepEqual(prefs.get(), DEFAULT_SOUND_PREFS);
    assert.doesNotThrow(() => prefs.set('effects', false));
  });
});
