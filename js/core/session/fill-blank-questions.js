// ==========================================================================
// MYENGLISHLIB - FILL-BLANK QUESTIONS (pure)
// Đục lỗ câu ví dụ + dựng câu hỏi 4 lựa chọn cho Điền từ (fill-blank).
// - headwordVariants / displayHeadword: xử lý headword có chú thích
//   ("catch (a bus)", "blond(e)", "city/town center", "as ... as").
// - findBlank: tìm đúng từ (hoặc dạng biến tố hợp lệ) trong câu, không có
//   fallback tuỳ tiện — không tìm thấy thì trả null.
// - buildFillBlankQuestions: mọi lựa chọn đều là headword dạng hiển thị
//   (kể cả đáp án), chấm theo id (correctOptionId).
// ==========================================================================

import { shuffle } from '../../utils/shuffle.js';

const QUOTES_RE = /[“”"]/g;
const APOSTROPHES = '’\'‘';
const APOSTROPHE_RE = /[’'‘]/;
const ELLIPSIS_RE = /\s*(?:\.\.\.|…)\s*/;
const LETTER_RE = /\p{L}$/u;

// Ranh giới từ theo Unicode: không dính chữ/số, không dính "chữ + ’" phía trước
// (tránh "clock" trong "o'clock") và không dính "chữ + -" (tránh "up" trong "grown-up").
const BOUNDARY_BEFORE = `(?<![\\p{L}\\p{N}])(?<![\\p{L}\\p{N}][${APOSTROPHES}\\-])`;
const BOUNDARY_AFTER = '(?![\\p{L}\\p{N}])(?!-\\p{L})';

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const normalize = (s) => collapse(s).toLowerCase();
const normalizePos = (v) => String(v ?? '').trim().toLowerCase();

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** Regex nguồn cho một đoạn chữ: khoảng trắng → \s+, mọi loại nháy đơn tương đương nhau. */
function literalSource(text) {
  let out = '';
  for (const part of String(text).split(/(\s+)/)) {
    if (!part) continue;
    if (/^\s+$/.test(part)) { out += '\\s+'; continue; }
    for (const ch of part) {
      out += APOSTROPHE_RE.test(ch) ? `[${APOSTROPHES}]` : escapeRegex(ch);
    }
  }
  return out;
}

// --------------------------------------------------------------------------
// Headword variants
// --------------------------------------------------------------------------

/** "businessman/woman" → "businesswoman": phần sau "/" thay phần đuôi chung (≥3 ký tự). */
function slashAlternative(first, alt) {
  let k = 0;
  while (k < first.length && k < alt.length && first[first.length - 1 - k] === alt[alt.length - 1 - k]) k++;
  if (k >= 3 && alt.length < first.length && first.length - k >= 3) {
    return first.slice(0, first.length - k) + alt;
  }
  return alt;
}

/** Mở rộng các nhóm ngoặc: mỗi nhóm giữ (bỏ dấu ngoặc) hoặc bỏ hẳn — giữ trước. */
function expandParens(text) {
  const m = /\(([^()]*)\)/.exec(text);
  if (!m) return [collapse(text.replace(/[()]/g, ''))];
  const head = text.slice(0, m.index);
  const tail = text.slice(m.index + m[0].length);
  return [
    ...expandParens(head + m[1] + tail),
    ...expandParens(head + tail)
  ];
}

/** Mở rộng "a/b" theo từng token (tích Descartes), giữ thứ tự xuất hiện. */
function expandSlashes(text) {
  let results = [''];
  for (const token of text.split(' ')) {
    let alts = [token];
    if (token.includes('/')) {
      const parts = token.split('/').filter(Boolean);
      alts = parts.length ? parts.map((p, i) => (i === 0 ? p : slashAlternative(parts[0], p))) : [token.replace(/\//g, '')];
    }
    const next = [];
    for (const prefix of results) {
      for (const alt of alts) next.push(prefix ? `${prefix} ${alt}` : alt);
    }
    results = next;
  }
  return results.map(collapse);
}

/**
 * Các cách viết có thể gặp trong câu của một headword (chữ thường, bỏ trùng),
 * nhiều từ trước, cùng số từ thì giữ thứ tự sinh (nội dung ngoặc giữ trước, "/" theo thứ tự).
 *   'catch (a bus)' → ['catch a bus', 'catch'];  'blond(e)' → ['blonde', 'blond']
 *   'city/town center' → ['city center', 'town center'];  'as ... as' → ['as']
 * @param {string} word
 * @returns {string[]}
 */
export function headwordVariants(word) {
  const base = normalize(word);
  if (!base) return [];

  const out = [];
  const seen = new Set();
  const add = (v) => {
    const t = collapse(v);
    if (!t || seen.has(t)) return;
    seen.add(t);
    out.push(t);
  };

  for (const p of expandParens(base)) {
    for (const s of expandSlashes(p)) {
      if (ELLIPSIS_RE.test(s)) s.split(ELLIPSIS_RE).forEach(add);
      else add(s);
    }
  }
  if (out.length === 0) add(base.replace(/[()/]/g, ' '));
  if (out.length === 0) add(base);

  const wordCount = (v) => v.split(' ').length;
  return out
    .map((v, i) => ({ v, i }))
    .sort((a, b) => wordCount(b.v) - wordCount(a.v) || a.i - b.i)
    .map((x) => x.v);
}

/**
 * Nhãn hiển thị của headword trên nút lựa chọn: bỏ phần trong ngoặc, "/" lấy phương án đầu.
 *   'blond(e)' → 'blond', 'city/town center' → 'city center', 'have (got) to' → 'have to'
 * Chữ thường, riêng đại từ "I" giữ hoa.
 * @param {string} word
 * @returns {string}
 */
export function displayHeadword(word) {
  const base = normalize(word);
  if (!base) return '';
  let text = collapse(base.replace(/\([^()]*\)/g, ' ').replace(/[()]/g, ''));
  text = text
    .split(' ')
    .map((tok) => (tok.includes('/') ? (tok.split('/').filter(Boolean)[0] ?? '') : tok))
    .filter(Boolean)
    .join(' ');
  if (!text) text = collapse(base.replace(/[()/]/g, ' ')) || base;
  return text.replace(/(?<![\p{L}\p{N}])i(?![\p{L}\p{N}])/gu, 'I');
}

// --------------------------------------------------------------------------
// Blank finding
// --------------------------------------------------------------------------

/** Các dạng biến tố được phép của từ cuối (chữ thường), dài trước. */
function inflectedForms(last) {
  const forms = new Set([last]);
  if (!LETTER_RE.test(last)) return [...forms];

  for (const suf of ['s', 'ed', 'ing', 'er', 'est', 'ly']) forms.add(last + suf);
  if (/(?:s|x|z|ch|sh|o)$/.test(last)) forms.add(last + 'es');      // box → boxes, go → goes
  if (last.endsWith('e')) {
    forms.add(last + 'd');                                            // like → liked
    const stem = last.slice(0, -1);                                   // make → making
    if (stem) for (const suf of ['ing', 'ed', 'er', 'est']) forms.add(stem + suf);
  }
  if (last.endsWith('y') && last.length > 1) {                        // study → studies/studied
    const stem = last.slice(0, -1);
    for (const suf of ['ies', 'ied', 'ier', 'iest']) forms.add(stem + suf);
  }
  if (/(?:^|[^aeiou])[aeiou][b-df-hj-np-tvz]$/.test(last)) {          // stop → stopped, big → bigger
    const c = last[last.length - 1];
    for (const suf of ['ed', 'ing', 'er', 'est']) forms.add(last + c + suf);
  }
  return [...forms].sort((a, b) => b.length - a.length);
}

/** Regex (gu + i) khớp một variant với biến tố chỉ ở từ cuối. */
function variantRegex(variant) {
  const words = variant.split(' ');
  const last = words.pop();
  const prefix = words.length ? literalSource(words.join(' ')) + '\\s+' : '';
  const lastAlt = inflectedForms(last).map(literalSource).join('|');
  return new RegExp(`${BOUNDARY_BEFORE}${prefix}(?:${lastAlt})${BOUNDARY_AFTER}`, 'iu');
}

/**
 * Tìm chỗ đục lỗ cho `word` trong `sentence`.
 * @param {string} sentence
 * @param {string} word - headword (có thể có chú thích ngoặc / "/")
 * @returns {{before: string, answer: string, after: string} | null}
 *   `answer` là đúng chuỗi con trong câu (giữ hoa/thường và dạng biến tố).
 */
export function findBlank(sentence, word) {
  if (typeof sentence !== 'string') return null;
  const text = sentence.replace(QUOTES_RE, '').trim();
  if (!text) return null;

  for (const variant of headwordVariants(word)) {
    const m = variantRegex(variant).exec(text);
    if (m) {
      return {
        before: text.slice(0, m.index),
        answer: m[0],
        after: text.slice(m.index + m[0].length)
      };
    }
  }
  return null;
}

/** Từ có câu ví dụ đục lỗ được hay không. */
export function isBlankable(word) {
  return !!(word && word.example_en) && findBlank(word.example_en, word.word) !== null;
}

// --------------------------------------------------------------------------
// Question building
// --------------------------------------------------------------------------

/** Từ loại: dữ liệu thật dùng part_of_speech.abbr; `pos` giữ cho dữ liệu cũ/test. */
function posOf(w) {
  return w.pos ?? w.part_of_speech?.abbr;
}

/** Các từ hợp lệ trong `list` (có id và word), bỏ id bị loại trừ và id trùng. */
function uniqueCandidates(list, seenIds) {
  const out = [];
  for (const w of Array.isArray(list) ? list : []) {
    if (!w || w.id === undefined || w.id === null || !w.word || seenIds.has(w.id)) continue;
    seenIds.add(w.id);
    out.push(w);
  }
  return out;
}

/** Chọn thêm distractor từ `candidates` (cùng từ loại trước), không trùng nhãn hiển thị. */
function pickInto(picked, candidates, needed, targetPos, usedTexts) {
  const samePos = [];
  const otherPos = [];
  for (const w of candidates) {
    if (targetPos && normalizePos(posOf(w)) === targetPos) samePos.push(w);
    else otherPos.push(w);
  }
  for (const w of [...shuffle(samePos), ...shuffle(otherPos)]) {
    if (picked.length >= needed) break;
    const text = displayHeadword(w.word);
    const key = text.toLowerCase();
    if (!text || usedTexts.has(key)) continue;
    usedTexts.add(key);
    picked.push({ id: w.id, text });
  }
}

/**
 * @param {Array<object>} targets - từ cần hỏi, theo đúng thứ tự (caller tự shuffle/slice)
 * @param {{pool?: Array<object>, fallback?: Array<object>, optionCount?: number}} [opts]
 * @returns {{
 *   questions: Array<{targetId: *, before: string, after: string, answer: string,
 *                     options: Array<{id: *, text: string}>, correctOptionId: *, item: object}>,
 *   skipped: Array<object>
 * }}
 */
export function buildFillBlankQuestions(targets, { pool = targets, fallback = [], optionCount = 4 } = {}) {
  const list = (Array.isArray(targets) ? targets : []).filter(Boolean);
  const n = Math.floor(Number(optionCount));
  const needed = Number.isFinite(n) ? Math.max(0, n - 1) : 3;

  const questions = [];
  const skipped = [];

  for (const target of list) {
    const blank = target.word && target.example_en ? findBlank(target.example_en, target.word) : null;
    if (!blank) {
      skipped.push(target);
      continue;
    }

    const targetText = displayHeadword(target.word);
    const usedTexts = new Set([targetText.toLowerCase()]);
    const targetPos = normalizePos(posOf(target));
    const seenIds = new Set([target.id]);
    const distractors = [];

    pickInto(distractors, uniqueCandidates(pool, seenIds), needed, targetPos, usedTexts);
    if (distractors.length < needed) {
      pickInto(distractors, uniqueCandidates(fallback, seenIds), needed, targetPos, usedTexts);
    }

    questions.push({
      targetId: target.id,
      before: blank.before,
      after: blank.after,
      answer: blank.answer,
      options: shuffle([{ id: target.id, text: targetText }, ...distractors]),
      correctOptionId: target.id,
      item: target
    });
  }

  return { questions, skipped };
}
