import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  SRS_STAGE_KEY, flashcardStartPosition, keepsFlashcardProgress, refreshDueList
} from '../js/core/practice/flashcard-resume.js';

describe('flashcardStartPosition: chặng', () => {
  test('không có vị trí đã lưu → thẻ đầu', () => {
    assert.deepEqual(flashcardStartPosition('1', null, 80), { index: 0, isCompleted: false });
  });

  test('khôi phục đúng thẻ đang học', () => {
    assert.deepEqual(flashcardStartPosition('3', { currentIndex: 12, isCompleted: false }, 80), { index: 12, isCompleted: false });
  });

  test('vị trí ngoài danh sách → thẻ đầu', () => {
    assert.deepEqual(flashcardStartPosition('3', { currentIndex: 99 }, 80), { index: 0, isCompleted: false });
    assert.deepEqual(flashcardStartPosition('3', { currentIndex: -2 }, 80), { index: 0, isCompleted: false });
  });

  test('đã học xong chặng → giữ màn hoàn thành', () => {
    assert.deepEqual(flashcardStartPosition('2', { currentIndex: 79, isCompleted: true }, 80), { index: 79, isCompleted: true });
  });

  test('danh sách rỗng không bao giờ là hoàn thành', () => {
    assert.deepEqual(flashcardStartPosition('2', { currentIndex: 0, isCompleted: true }, 0), { index: 0, isCompleted: false });
  });
});

describe('flashcardStartPosition: Ôn Hôm Nay', () => {
  test('F5 giữa lượt: bắt đầu lại từ đầu danh sách đến hạn còn lại (không nhảy qua từ còn hạn)', () => {
    // 5 từ đến hạn, đã chấm 2 → còn 3; vị trí cũ 2 không được dùng cho danh sách mới
    assert.deepEqual(flashcardStartPosition(SRS_STAGE_KEY, { currentIndex: 2, isCompleted: false }, 3), { index: 0, isCompleted: false });
  });

  test('đã xong một lần → lần sau vẫn mở danh sách đến hạn hiện tại', () => {
    assert.deepEqual(flashcardStartPosition(SRS_STAGE_KEY, { currentIndex: 4, isCompleted: true }, 3), { index: 0, isCompleted: false });
  });
});

describe('keepsFlashcardProgress', () => {
  test('chặng lưu vị trí, Ôn Hôm Nay thì không', () => {
    assert.equal(keepsFlashcardProgress('1'), true);
    assert.equal(keepsFlashcardProgress(10), true);
    assert.equal(keepsFlashcardProgress(SRS_STAGE_KEY), false);
  });
});

describe('refreshDueList: Ôn Hôm Nay sau sync', () => {
  test('chưa chạm thẻ nào → lấy hẳn danh sách mới, vẽ lại từ đầu', () => {
    assert.deepEqual(refreshDueList([1, 2], [3, 1, 2], { index: 0, flipped: false }), { ids: [3, 1, 2], changed: true, restart: true });
  });

  test('danh sách không đổi → không làm gì', () => {
    assert.equal(refreshDueList([1, 2], [1, 2], { index: 0 }).changed, false);
    assert.equal(refreshDueList([1, 2, 3], [3], { index: 1, flipped: true }).changed, false); // 2 đã chấm vẫn giữ, 3 vẫn ở sau
  });

  test('thẻ đầu đang lật → giữ thẻ đó, chỉ thay phần sau', () => {
    assert.deepEqual(refreshDueList([1, 2], [1, 5, 2], { index: 0, flipped: true }), { ids: [1, 5, 2], changed: true, restart: false });
    assert.deepEqual(refreshDueList([1, 2], [5], { index: 0, flipped: true }), { ids: [1, 5], changed: true, restart: false });
  });

  test('đang ở giữa → giữ các thẻ đã qua và thẻ hiện tại', () => {
    // thẻ 1, 2 đã chấm (không còn đến hạn), đang ở 3; cloud thêm 9, bỏ 4
    assert.deepEqual(refreshDueList([1, 2, 3, 4], [3, 9], { index: 2 }), { ids: [1, 2, 3, 9], changed: true, restart: false });
  });

  test('vị trí đã qua mà không có gì mới → không đổi', () => {
    assert.equal(refreshDueList([1, 2, 3], [2, 3], { index: 1 }).changed, false);
  });

  test('màn hoàn thành → giữ danh sách', () => {
    assert.deepEqual(refreshDueList([1, 2], [7], { index: 1, completed: true }), { ids: [1, 2], changed: false, restart: false });
  });

  test('danh sách đang rỗng (trạng thái trống) → nhận danh sách mới', () => {
    assert.deepEqual(refreshDueList([], [4, 5]), { ids: [4, 5], changed: true, restart: true });
  });
});
