import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  SRS_STAGE_KEY, flashcardStartPosition, keepsFlashcardProgress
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
