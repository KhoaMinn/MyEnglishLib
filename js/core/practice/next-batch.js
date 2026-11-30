// ==========================================================================
// MYENGLISHLIB - LƯỢT TIẾP THEO TRONG CÙNG MỘT POOL
// "Làm Tiếp N Câu" lấy các từ CHƯA hỏi của pool (ví dụ 25 từ đến hạn của Ôn Hôm Nay,
// mỗi lượt 10 câu: 10 → 10 → 5), thay vì bốc ngẫu nhiên lại từ cả pool và lặp từ đã làm.
// Hết từ chưa hỏi thì bắt đầu vòng mới trên cả pool.
// Module thuần: import được trong Node (không DOM, không storage).
// ==========================================================================

import { resolveCount } from './setup.js';

const idOf = (w) => Number(w?.id);

/** Số từ của pool chưa nằm trong `doneIds`. */
export function remainingInPool(pool, doneIds = []) {
  const done = new Set((doneIds || []).map(Number));
  return (pool || []).filter(w => !done.has(idOf(w))).length;
}

/**
 * Chọn các từ cho lượt kế tiếp.
 * @param {Array<{id:number}>} pool    pool gốc (đã lọc từ dùng được)
 * @param {number[]} doneIds           id đã hỏi ở các lượt trước (cùng pool)
 * @param {number|string} count        số câu mỗi lượt ('all' = hết pool)
 * @param {(arr:Array)=>Array} shuffle hàm xáo (truyền vào để test cố định)
 * @returns {{ targets: Array, doneIds: number[], fresh: boolean }}
 *   `fresh` = true khi pool đã hỏi hết nên bắt đầu vòng mới; `doneIds` là danh sách sau lượt này.
 */
export function pickNextBatch(pool, doneIds, count, shuffle) {
  const all = Array.isArray(pool) ? pool : [];
  const done = new Set((doneIds || []).map(Number));
  let candidates = all.filter(w => !done.has(idOf(w)));
  const fresh = candidates.length === 0;
  if (fresh) candidates = all;

  const n = resolveCount(count, candidates.length);
  const targets = shuffle(candidates).slice(0, n);
  const base = fresh ? [] : [...done];
  return { targets, doneIds: [...base, ...targets.map(idOf)], fresh };
}

/** Lượt đầu của một pool: mọi từ đã chọn là "đã hỏi". */
export function firstBatch(pool, count, shuffle) {
  return pickNextBatch(pool, [], count, shuffle);
}
