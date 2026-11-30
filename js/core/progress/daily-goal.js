// ==========================================================================
// MYENGLISHLIB - MỤC TIÊU HÔM NAY (pure)
// Số từ đã luyện trong ngày (mọi lần xem thẻ / trả lời, mỗi từ tính một lần) so với
// mục tiêu người học chọn (GLOSSARY "Mục tiêu hôm nay"). Không đụng window/DOM.
// ==========================================================================

export const DAILY_GOAL_OPTIONS = Object.freeze([30, 50, 100]);
export const DEFAULT_DAILY_GOAL = 30;

/**
 * Mục tiêu đã lưu → một trong DAILY_GOAL_OPTIONS. Giá trị cũ ngoài danh sách (vd. 10, 20 trước đây)
 * lên mức gần nhất không nhỏ hơn nó, lớn hơn mức cao nhất thì về mức cao nhất; hỏng thì mặc định.
 */
export function normalizeDailyGoal(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return DEFAULT_DAILY_GOAL;
  return DAILY_GOAL_OPTIONS.find(o => o >= n) ?? DAILY_GOAL_OPTIONS[DAILY_GOAL_OPTIONS.length - 1];
}

/**
 * @returns {{ count: number, goal: number, left: number, done: boolean, ratio: number }}
 *   ratio trong [0, 1]; học quá mục tiêu vẫn giữ count thật.
 */
export function dailyGoalProgress(count, goal) {
  const g = normalizeDailyGoal(goal);
  const c = Math.max(0, Math.floor(Number(count) || 0));
  return { count: c, goal: g, left: Math.max(0, g - c), done: c >= g, ratio: Math.min(1, c / g) };
}

/** Lần luyện này vừa làm đạt mục tiêu? (trước chưa đạt, sau đạt) */
export function reachedGoalNow(before, after, goal) {
  const g = normalizeDailyGoal(goal);
  return Number(before) < g && Number(after) >= g;
}
