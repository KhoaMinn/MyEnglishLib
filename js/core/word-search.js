// ==========================================================================
// MYENGLISHLIB - WORD SEARCH (tìm từ ở Từ điển)
// Thuần, không đụng DOM: import được trong Node (tests/word-search.test.js).
//
// - Không phân biệt dấu: "san bay" tìm được "sân bay", "mau" tìm được "màu", "mau lẹ".
// - Từ tiếng Anh và nghĩa tiếng Việt khớp theo chuỗi con; chủ đề chỉ khớp khi chuỗi tìm
//   là đầu một chữ của tên chủ đề ("food" → "Food & drink"), để "cat" không kéo cả
//   chủ đề "Communication" vào.
// - Kết quả xếp theo độ khớp: trùng từ → đầu từ / trùng nghĩa → đầu chữ trong nghĩa
//   → chuỗi con trong từ → chuỗi con trong nghĩa → chủ đề; từ khớp đúng cả dấu như đã gõ
//   luôn đứng trước từ chỉ khớp khi bỏ dấu. Cùng hạng thì giữ thứ tự gốc.
// ==========================================================================

/** Chữ thường, bỏ dấu tiếng Việt (NFD + bỏ dấu kết hợp, đ → d), gộp khoảng trắng. */
export function normalizeSearch(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

const lower = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Hạng khớp của một chuỗi đã chuẩn hoá (nhỏ hơn = khớp hơn); Infinity = không khớp. */
function baseRank(word, meaning, topic, q, wordStart) {
  if (word === q) return 0;
  if (word.startsWith(q)) return 1;
  if (meaning.split(/\s*[,;/]\s*/).some(part => part === q)) return 1;
  if (wordStart.test(meaning)) return 2;
  if (word.includes(q)) return 3;
  if (meaning.includes(q)) return 4;
  if (wordStart.test(topic)) return 5;
  return Infinity;
}

/**
 * Lọc + xếp hạng danh sách từ theo chuỗi tìm. Chuỗi rỗng → trả lại nguyên danh sách.
 * @param {Array<{ word: string, meaning_vi?: string, topic?: string }>} words
 * @param {string} query
 * @returns {Array} các từ khớp (mảng mới)
 */
export function searchWords(words, query) {
  const list = Array.isArray(words) ? words : [];
  const q = normalizeSearch(query);
  if (!q) return list.slice();
  const rawQ = lower(query);
  const wordStart = new RegExp(`(^|[^a-z0-9])${escapeRegExp(q)}`);

  const ranked = [];
  list.forEach((w, index) => {
    if (!w) return;
    const rank = baseRank(normalizeSearch(w.word), normalizeSearch(w.meaning_vi), normalizeSearch(w.topic), q, wordStart);
    if (rank === Infinity) return;
    // Gõ đúng dấu ("màu") thì từ có đúng dấu đó lên trước từ chỉ khớp khi bỏ dấu ("mau lẹ")
    const exactAccent = lower(w.word).includes(rawQ) || lower(w.meaning_vi).includes(rawQ) ? 0 : 1;
    ranked.push({ w, key: exactAccent * 10 + rank, index });
  });
  ranked.sort((a, b) => a.key - b.key || a.index - b.index);
  return ranked.map(r => r.w);
}
