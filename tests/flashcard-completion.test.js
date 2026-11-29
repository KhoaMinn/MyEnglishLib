import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { flashcardCompletionAction } from '../js/core/practice/flashcard-completion.js';

describe('flashcardCompletionAction', () => {
  test('chặng → bài kiểm tra của chặng', () => {
    assert.deepEqual(flashcardCompletionAction('3'), { kind: 'test', label: 'Làm Bài Kiểm Tra', href: 'test.html?stage=3' });
  });

  test('Ôn Hôm Nay hết từ đến hạn → Về Tiến Trình, không có link kiểm tra', () => {
    const a = flashcardCompletionAction('srs', 0);
    assert.equal(a.kind, 'home');
    assert.equal(a.href, 'index.html');
    assert.equal(a.label, 'Về Tiến Trình');
  });

  test('Ôn Hôm Nay còn từ đến hạn → giữ bài kiểm tra ôn', () => {
    assert.deepEqual(flashcardCompletionAction('srs', 4), { kind: 'test', label: 'Làm Bài Kiểm Tra', href: 'test.html?mode=srs&autostart=1' });
  });

  test('số đến hạn hỏng coi như 0', () => {
    assert.equal(flashcardCompletionAction('srs', undefined).kind, 'home');
    assert.equal(flashcardCompletionAction('srs', NaN).kind, 'home');
  });
});
