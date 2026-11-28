// Word-progress policy constants. Single source of truth — no imports.

export const DAY_MS = 24 * 60 * 60 * 1000;

export const WORD_STATUS = Object.freeze({
  NEW: 'new',
  LEARNING: 'learning',
  REVIEW: 'review',
  MASTERED: 'mastered'
});

// Leitner box → review interval in days.
export const INTERVAL_DAYS = Object.freeze({ 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 });

export const MAX_BOX = 5;
export const MASTERED_BOX = 4;            // box >= 4 → mastered
export const RESOLVE_STREAK = 3;          // consecutiveCorrect >= 3 → mistake resolved (Sổ từ sai)
export const CHECKPOINT_PASS_PERCENT = 80;
export const EXCELLENT_PERCENT = 80;      // nhãn "Hoàn Thành Xuất Sắc" ở bài luyện tập thường (không phải checkpoint)
export const TOTAL_STAGES = 10;
export const CHECKPOINT_QUESTION_COUNT = 20;  // số câu của bài checkpoint chặng
export const DEFAULT_QUESTION_COUNT = 10;
