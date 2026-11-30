// ==========================================================================
// MYENGLISHLIB - CHOICE QUESTIONS (pure)
// Dựng câu hỏi trắc nghiệm 4 lựa chọn — dùng chung cho Quiz và Ôn từ sai.
// ==========================================================================

import { shuffle } from '../../utils/shuffle.js';

const normalizeText = (v) => String(v ?? '').trim().toLowerCase();
const normalizePos = (v) => String(v ?? '').trim().toLowerCase();

/** Văn bản hiển thị của một lựa chọn theo hướng câu hỏi. */
function displayText(word, type) {
  return normalizeText(type === 'en_to_vi' ? word?.meaning_vi : word?.word);
}

/** Các từ hợp lệ trong `list`, bỏ id bị loại trừ và id trùng. */
function uniqueCandidates(list, excludedIds) {
  const seen = new Set(excludedIds);
  const out = [];
  for (const w of Array.isArray(list) ? list : []) {
    if (!w || w.id === undefined || w.id === null || seen.has(w.id)) continue;
    seen.add(w.id);
    out.push(w);
  }
  return out;
}

/**
 * Chọn tối đa `needed` distractor: ưu tiên cùng `pos` với target (ngẫu nhiên trong
 * từng nhóm), không bao giờ trùng văn bản hiển thị với target hoặc lựa chọn khác.
 */
/** Từ loại: dữ liệu thật dùng part_of_speech.abbr; `pos` giữ cho dữ liệu cũ/test. */
function posOf(w) {
  return w.pos ?? w.part_of_speech?.abbr;
}

function pickDistractors(target, candidates, needed, type) {
  const targetPos = normalizePos(posOf(target));
  const samePos = [];
  const otherPos = [];
  for (const w of candidates) {
    if (targetPos && normalizePos(posOf(w)) === targetPos) samePos.push(w);
    else otherPos.push(w);
  }

  const usedTexts = new Set([displayText(target, type)]);
  const picked = [];
  for (const w of [...shuffle(samePos), ...shuffle(otherPos)]) {
    if (picked.length >= needed) break;
    const text = displayText(w, type);
    if (usedTexts.has(text)) continue;
    usedTexts.add(text);
    picked.push(w);
  }
  return picked;
}

/**
 * @param {Array<object>} targets - từ cần hỏi, theo đúng thứ tự (caller tự shuffle/slice)
 * @param {{pool?: Array<object>, fallback?: Array<object>, mode?: 'mixed'|'en_to_vi'|'vi_to_en', optionCount?: number}} [opts]
 * @returns {Array<{targetId: number, target: object, options: object[], correctOptionId: number, type: 'en_to_vi'|'vi_to_en'}>}
 */
export function buildChoiceQuestions(targets, { pool = targets, fallback = [], mode = 'mixed', optionCount = 4 } = {}) {
  const list = (Array.isArray(targets) ? targets : []).filter(Boolean);
  const n = Math.floor(Number(optionCount));
  const needed = Number.isFinite(n) ? Math.max(0, n - 1) : 3;

  return list.map((target, idx) => {
    let type;
    if (mode === 'en_to_vi' || mode === 'vi_to_en') type = mode;
    else type = idx % 2 === 0 ? 'en_to_vi' : 'vi_to_en';

    const poolCandidates = uniqueCandidates(pool, [target.id]);
    let distractors = pickDistractors(target, poolCandidates, needed, type);

    if (distractors.length < needed) {
      const fallbackCandidates = uniqueCandidates(fallback, [target.id, ...poolCandidates.map((w) => w.id)]);
      if (fallbackCandidates.length) {
        distractors = pickDistractors(target, [...poolCandidates, ...fallbackCandidates], needed, type);
      }
    }

    return {
      targetId: target.id,
      target,
      options: shuffle([target, ...distractors]),
      correctOptionId: target.id,
      type
    };
  });
}
