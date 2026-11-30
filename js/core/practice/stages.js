// Stage catalog over ROADMAP_STAGES. Pure — safe to import in plain Node.
import { ROADMAP_STAGES } from '../../data/roadmap-data.js';

function toInt(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) return Number(value);
  // Chặng có `key` (ví dụ 'a2_advance' = chặng 11): URL dùng key thay cho số
  if (typeof value === 'string') {
    const byKey = ROADMAP_STAGES.find(s => s.key && s.key === value.trim());
    if (byKey) return byKey.stage;
  }
  return null;
}

/** Giá trị `stage=` trong URL: key nếu chặng có key, không thì số. Không có chặng → null. */
export function stageParam(stageId) {
  const stg = getStage(stageId);
  if (!stg) return null;
  return stg.key || String(stg.stage);
}

/** Chặng mở khoá riêng (A2 Nâng Cao)? */
export function isGatedStage(stageId) {
  return !!getStage(stageId)?.gated;
}

/**
 * Chặng hiện cho người học: mọi chặng thường, cộng chặng mở khoá riêng khi `words` có từ của nó
 * (data-loader chỉ gộp từ A2 Nâng Cao sau khi mở quà).
 */
export function visibleStages(words) {
  const counts = stageWordCounts(words);
  return ROADMAP_STAGES.filter(s => !s.gated || (counts.get(s.stage) ?? 0) > 0);
}

/** Id lớn nhất của các chặng thường (880). */
export function baseMaxWordId() {
  return Math.max(...ROADMAP_STAGES.filter(s => !s.gated).map(s => s.wordRange[1]));
}

/** Chỉ từ của các chặng thường (bỏ A2 Nâng Cao): bộ từ của lượt có xếp hạng. */
export function baseWordsOnly(words) {
  const max = baseMaxWordId();
  return (Array.isArray(words) ? words : []).filter(w => Number(w?.id) >= 1 && Number(w?.id) <= max);
}

/** Shallow copy of the stage list (stage objects are shared — do not mutate). */
export function getStages() {
  return [...ROADMAP_STAGES];
}

/** Stage object for a number or numeric string, else null. */
export function getStage(stageId) {
  const n = toInt(stageId);
  if (n === null) return null;
  return ROADMAP_STAGES.find(s => s.stage === n) || null;
}

/** Stage number whose wordRange (inclusive) contains wordId, else null. */
export function stageOfWord(wordId) {
  const id = toInt(wordId);
  if (id === null) return null;
  const stg = ROADMAP_STAGES.find(s => id >= s.wordRange[0] && id <= s.wordRange[1]);
  return stg ? stg.stage : null;
}

/** Words of one stage (input order kept). 'all'/null/undefined/invalid → copy of all words. */
export function wordsInStage(words, stageId) {
  const list = Array.isArray(words) ? words : [];
  const stg = getStage(stageId);
  if (!stg) return [...list];
  const [start, end] = stg.wordRange;
  return list.filter(w => {
    const id = Number(w?.id);
    return id >= start && id <= end;
  });
}

/** Map<stageNumber, count> of `words` per stage; every stage present (0 when empty). */
export function stageWordCounts(words) {
  const counts = new Map(ROADMAP_STAGES.map(s => [s.stage, 0]));
  for (const w of Array.isArray(words) ? words : []) {
    const stage = stageOfWord(w?.id);
    if (stage !== null) counts.set(stage, counts.get(stage) + 1);
  }
  return counts;
}

export function stageCount() {
  return ROADMAP_STAGES.length;
}
