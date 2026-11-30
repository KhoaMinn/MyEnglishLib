// ==========================================================================
// MYENGLISHLIB - A2 NÂNG CAO (pure)
// Học hết 880 từ A1/A2 thì Món Quà Bí Ẩn ở Lộ trình có nút "Mở Quà"; bấm là mở luôn chặng 11
// "A2 Nâng Cao" (vocabulary_a2_advance.json, id từ 881). Trước khi mở, data-loader không tải file
// đó nên mọi màn (Từ điển, bài luyện, mini-game, Lộ trình) đều không thấy từ A2 Nâng Cao.
// Dấu "đã mở quà" lưu theo máy; máy khác coi như đã mở khi tài khoản đã học từ A2 Nâng Cao nào đó
// (danh sách đã học được đồng bộ).
// ==========================================================================

import { ROADMAP_STAGES } from '../../data/roadmap-data.js';

export const A2_ADVANCE_FILE = './vocabulary_a2_advance.json';
/** localStorage: '1' khi máy này đã bấm Mở Quà. */
export const A2_ADVANCE_OPENED_KEY = 'myenglishlib_a2_advance_opened';

const gated = ROADMAP_STAGES.find(s => s.gated);
/** Số chặng của A2 Nâng Cao (11). */
export const A2_ADVANCE_STAGE = gated ? gated.stage : null;
const [ADV_MIN, ADV_MAX] = gated ? gated.wordRange : [Infinity, -Infinity];

/** Id thuộc A2 Nâng Cao? */
export function isA2AdvanceId(id) {
  const n = Number(id);
  return Number.isInteger(n) && n >= ADV_MIN && n <= ADV_MAX;
}

/**
 * Tiến độ mở hộp quà: chỉ đếm id đã học có trong bộ 880 từ (`baseWords`).
 * @param {Iterable<number|string>} learnedIds storage.getLearnedWords()
 * @param {Array<{id:number}>} baseWords từ A1/A2 (không gồm A2 Nâng Cao)
 * @returns {{ learned: number, total: number, percent: number, ready: boolean }}
 */
export function giftProgress(learnedIds, baseWords) {
  const ids = new Set((Array.isArray(baseWords) ? baseWords : [])
    .map(w => Number(w?.id)).filter(id => Number.isFinite(id) && !isA2AdvanceId(id)));
  const total = ids.size;
  const seen = new Set();
  for (const id of learnedIds ?? []) {
    const n = Number(id);
    if (ids.has(n)) seen.add(n);
  }
  const learned = seen.size;
  const percent = total > 0 ? Math.round((learned / total) * 100) : 0;
  return { learned, total, percent, ready: total > 0 && learned >= total };
}

/**
 * A2 Nâng Cao đã mở cho người học này?
 * Mở khi máy này đã bấm Mở Quà, hoặc tài khoản đã học ít nhất một từ A2 Nâng Cao (mở ở máy khác).
 * @param {{ learnedIds?: Iterable<number|string>, opened?: boolean }} input
 */
export function isA2AdvanceUnlocked({ learnedIds, opened } = {}) {
  if (opened) return true;
  for (const id of learnedIds ?? []) if (isA2AdvanceId(id)) return true;
  return false;
}
