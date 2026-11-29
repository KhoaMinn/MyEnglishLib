import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { flashcardOutcome } from '../js/core/practice/flashcard-view.js';

describe('flashcardOutcome', () => {
  test('lướt qua thẻ chưa lật không ghi gì', () => {
    assert.equal(flashcardOutcome('next'), null);
    assert.equal(flashcardOutcome('prev'), null);
    assert.equal(flashcardOutcome('next', { showingBack: true }), null);
  });

  test('lật sang mặt sau lần đầu ghi view', () => {
    assert.equal(flashcardOutcome('flip', { showingBack: true, viewCounted: false }), 'view');
  });

  test('lật lại mặt trước hoặc lật lần nữa không ghi thêm', () => {
    assert.equal(flashcardOutcome('flip', { showingBack: false, viewCounted: false }), null);
    assert.equal(flashcardOutcome('flip', { showingBack: true, viewCounted: true }), null);
  });

  test('chấm thẻ ghi đúng/sai, kể cả khi chưa lật', () => {
    assert.equal(flashcardOutcome('remembered'), 'correct');
    assert.equal(flashcardOutcome('forgot'), 'wrong');
  });

  test('79 lần Tiếp Theo không lật: không thẻ nào được tính', () => {
    const recorded = Array.from({ length: 79 }, () => flashcardOutcome('next')).filter(Boolean);
    assert.deepEqual(recorded, []);
  });
});
