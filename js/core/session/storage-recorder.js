// ==========================================================================
// MYENGLISHLIB - STORAGE RECORDER
// Adapter nối Practice Session với storage (Word Progress, checkpoint, attempts).
// Test dùng recorder in-memory thay cho file này.
// ==========================================================================

import { storage } from '../storage.js';

export const storageRecorder = {
  recordAnswer(wordId, correct, details) {
    return storage.recordWordInteraction(wordId, correct ? 'correct' : 'wrong', details);
  },
  finishCheckpoint(stageId, score, total) {
    return storage.finishStageCheckpoint(stageId, score, total);
  },
  recordAttempt(attempt) {
    return storage.recordAttempt(attempt);
  },
  incrementCompletedTests() {
    return storage.incrementCompletedTests();
  }
};
