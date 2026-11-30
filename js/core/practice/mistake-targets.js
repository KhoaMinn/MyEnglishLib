// ==========================================================================
// MYENGLISHLIB - CHỌN TỪ CHO LƯỢT ÔN SỔ TỪ SAI
// Logic thuần (không DOM, không storage): hình thức ôn, số câu, chọn từ nào.
// ==========================================================================

/** Hình thức ôn ở Sổ từ sai. */
export const MISTAKE_FORMATS = Object.freeze(['quiz', 'word-rain']);
export const DEFAULT_MISTAKE_FORMAT = 'quiz';

/** Giá trị "Số lượng câu hỏi" = ôn toàn bộ từ sai. */
export const MISTAKE_COUNT_ALL = 'all';
export const DEFAULT_MISTAKE_COUNT = 10;

export function parseMistakeFormat(value) {
  return MISTAKE_FORMATS.includes(value) ? value : DEFAULT_MISTAKE_FORMAT;
}

/** 'all' giữ nguyên; số nguyên dương giữ nguyên; còn lại → mặc định 10. */
export function parseMistakeCount(value) {
  if (value === MISTAKE_COUNT_ALL) return MISTAKE_COUNT_ALL;
  const n = typeof value === 'number' ? value : parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MISTAKE_COUNT;
}

/**
 * Chọn các bản ghi từ sai cho một lượt: ưu tiên từ sai nhiều nhất, rồi cắt theo số câu.
 * @param {Array<{id: number, wrongCount?: number}>} mistakes
 * @param {number|'all'} count
 * @param {(id: number) => boolean} [isKnown] chỉ giữ từ có trong từ điển
 * @returns {Array<object>} không xáo trộn — caller tự xáo nếu cần
 */
export function pickMistakeTargets(mistakes, count, isKnown = () => true) {
  const known = (Array.isArray(mistakes) ? mistakes : []).filter(m => m && isKnown(m.id));
  const sorted = [...known].sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0));
  const n = parseMistakeCount(count);
  return n === MISTAKE_COUNT_ALL ? sorted : sorted.slice(0, n);
}
