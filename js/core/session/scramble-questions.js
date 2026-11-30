// ==========================================================================
// MYENGLISHLIB - SCRAMBLE QUESTION HELPERS (PURE)
// Tách câu thành token + xáo token sao cho KHÔNG trùng thứ tự gốc (khi có thể).
// Không phụ thuộc DOM — chạy được trong Node thuần.
// ==========================================================================

import { shuffle } from '../../utils/shuffle.js';

/** Câu → các token (bỏ ngoặc kép và dấu câu cuối câu). */
export function tokenizeSentence(sentence) {
  return String(sentence || '')
    .replace(/[“"”]/g, '')
    .replace(/[.?!]$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Text của một token: object `{ text }` hoặc chuỗi thuần. */
function textOf(token) {
  return token && typeof token === 'object' ? String(token.text) : String(token);
}

function sameTextSequence(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (textOf(a[i]) !== textOf(b[i])) return false;
  }
  return true;
}

/**
 * Xáo token → mảng MỚI có chuỗi `text` khác thứ tự gốc bất cứ khi nào có thể
 * (ít nhất hai token khác text). Mọi token cùng text → trả bản sao.
 * Thử tối đa `maxTries` lần; vẫn trùng thì xoay vòng một vị trí
 * (xoay 1 bước chỉ trùng gốc khi mọi phần tử bằng nhau → luôn khác khi có thể).
 */
export function scrambleTokens(tokens, { shuffleFn = shuffle, maxTries = 20 } = {}) {
  const original = Array.isArray(tokens) ? [...tokens] : [];
  if (original.length < 2) return original;

  const firstText = textOf(original[0]);
  if (original.every((t) => textOf(t) === firstText)) return original;

  const tries = Math.max(0, Number.isFinite(Number(maxTries)) ? Math.floor(Number(maxTries)) : 0);
  for (let i = 0; i < tries; i++) {
    const candidate = shuffleFn([...original]);
    if (Array.isArray(candidate) && candidate.length === original.length && !sameTextSequence(candidate, original)) {
      return [...candidate];
    }
  }

  return [...original.slice(1), original[0]];
}
