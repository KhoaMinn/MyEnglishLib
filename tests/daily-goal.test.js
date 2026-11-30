import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  DAILY_GOAL_OPTIONS, DEFAULT_DAILY_GOAL, normalizeDailyGoal, dailyGoalProgress, reachedGoalNow
} from '../js/core/progress/daily-goal.js';

describe('Mục tiêu hôm nay', () => {
  test('lựa chọn và mặc định', () => {
    assert.deepEqual([...DAILY_GOAL_OPTIONS], [30, 50, 100]);
    assert.ok(DAILY_GOAL_OPTIONS.includes(DEFAULT_DAILY_GOAL));
  });
  test('normalizeDailyGoal: chỉ 30/50/100; giá trị cũ lên mức gần nhất; hỏng → mặc định', () => {
    assert.equal(normalizeDailyGoal('50'), 50);
    assert.equal(normalizeDailyGoal(10), 30);
    assert.equal(normalizeDailyGoal(20), 30);
    assert.equal(normalizeDailyGoal(60), 100);
    assert.equal(normalizeDailyGoal(500), 100);
    assert.equal(normalizeDailyGoal(0), DEFAULT_DAILY_GOAL);
    assert.equal(normalizeDailyGoal('abc'), DEFAULT_DAILY_GOAL);
    assert.equal(normalizeDailyGoal(null), DEFAULT_DAILY_GOAL);
  });
  test('tiến độ: còn lại, đạt, tỉ lệ không vượt 1', () => {
    assert.deepEqual(dailyGoalProgress(15, 30), { count: 15, goal: 30, left: 15, done: false, ratio: 0.5 });
    const over = dailyGoalProgress(33, 30);
    assert.equal(over.done, true);
    assert.equal(over.left, 0);
    assert.equal(over.ratio, 1);
    assert.equal(over.count, 33);
    assert.equal(dailyGoalProgress(-2, 30).count, 0);
  });
  test('reachedGoalNow chỉ đúng ở lần vượt mốc', () => {
    assert.equal(reachedGoalNow(29, 30, 30), true);
    assert.equal(reachedGoalNow(30, 31, 30), false);
    assert.equal(reachedGoalNow(5, 6, 30), false);
  });
});
