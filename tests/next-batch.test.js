import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pickNextBatch, firstBatch, remainingInPool } from '../js/core/practice/next-batch.js';

const pool = Array.from({ length: 25 }, (_, i) => ({ id: i + 1 }));
const identity = (a) => [...a];
const ids = (ws) => ws.map(w => w.id);

describe('lượt tiếp theo trong cùng pool (Ôn Hôm Nay 25 từ, 10 câu/lượt)', () => {
  test('10 → 10 → 5: mỗi từ chỉ hỏi một lần cho tới khi hết pool', () => {
    const a = firstBatch(pool, 10, identity);
    assert.deepEqual(ids(a.targets), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(remainingInPool(pool, a.doneIds), 15);

    const b = pickNextBatch(pool, a.doneIds, 10, identity);
    assert.deepEqual(ids(b.targets), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    assert.equal(b.fresh, false);

    const c = pickNextBatch(pool, b.doneIds, 10, identity);
    assert.deepEqual(ids(c.targets), [21, 22, 23, 24, 25]);   // lượt cuối ngắn hơn
    assert.equal(remainingInPool(pool, c.doneIds), 0);
  });

  test('hết pool thì bắt đầu vòng mới trên cả pool, doneIds đặt lại', () => {
    const all = pool.map(w => w.id);
    const next = pickNextBatch(pool, all, 10, identity);
    assert.equal(next.fresh, true);
    assert.equal(next.targets.length, 10);
    assert.deepEqual(next.doneIds, ids(next.targets));
  });

  test('count = all lấy hết từ chưa hỏi', () => {
    const next = pickNextBatch(pool, [1, 2, 3], 'all', identity);
    assert.equal(next.targets.length, 22);
  });

  test('không đụng vào pool đầu vào và không lặp id trong doneIds', () => {
    const copy = pool.map(w => ({ ...w }));
    const a = firstBatch(copy, 10, identity);
    const b = pickNextBatch(copy, a.doneIds, 10, identity);
    assert.deepEqual(copy, pool);
    assert.equal(new Set(b.doneIds).size, b.doneIds.length);
  });

  test('doneIds có id lạ hoặc kiểu chuỗi vẫn đúng', () => {
    assert.equal(remainingInPool(pool, ['1', 2, 999]), 23);
  });

  test('pool rỗng: không có từ nào', () => {
    const r = pickNextBatch([], [], 10, identity);
    assert.deepEqual(r.targets, []);
  });
});
