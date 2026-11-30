// ==========================================================================
// MYENGLISHLIB - GHÉP CẶP: QUY TẮC (pure)
// Game 60 giây: bàn 16 thẻ (8 cặp), chạm hai thẻ cùng nghĩa để ghép, dọn sạch bàn thì
// chia bàn mới khó hơn. Mỗi lượt chơi chỉ một chế độ: chữ, thẻ loa hoặc thẻ úp (GLOSSARY "Ghép Cặp"). File này quyết định lộ trình bàn, điểm,
// phần thưởng combo, cách chia thẻ; js/engines/match-game.js chỉ vẽ và hẹn giờ.
// Không đụng window/DOM.
// ==========================================================================


/** Chế độ chơi (chọn một cho cả lượt) và bảng xếp hạng riêng của từng chế độ. */
export const MATCH_MODES = Object.freeze(['text', 'audio', 'down']);
export const MATCH_MODE_LABELS = Object.freeze({ text: 'Ghép Thẻ', audio: 'Thẻ Loa', down: 'Thẻ Úp' });
export const MATCH_GAME_IDS = Object.freeze({ text: 'matchPairs', audio: 'matchAudio', down: 'matchMemory' });
export const ROUND_SECONDS = 60;
export const CLEAR_BONUS_SECONDS = 5;      // dọn sạch một bàn
export const COMBO_BONUS_EVERY = 5;        // cứ 5 cặp liên tiếp…
export const COMBO_BONUS_SECONDS = 5;      // …được thêm 5 giây
export const WRONG_PENALTY_SECONDS = 2;    // ghép sai ở bàn ngửa (bàn úp không phạt giờ)
export const FREEZE_SECONDS = 3;
export const POWER_CAP = 3;                // giữ tối đa mỗi loại phần thưởng
export const FREEZE_AT_COMBO = 5;
export const HINT_AT_COMBO = 8;
export const PAIR_POINTS = 10;
export const MAX_MULTIPLIER = 5;
export const MIN_POOL = 8;                 // cần ít nhất 8 từ khác nhau cho một bàn đầy

/** Chế độ lạ / thiếu → chữ. */
export function normalizeMatchMode(mode) {
  return MATCH_MODES.includes(mode) ? mode : 'text';
}

/** Id bảng xếp hạng (`games/{id}/scores`) của chế độ. */
export function matchGameId(mode) {
  return MATCH_GAME_IDS[normalizeMatchMode(mode)];
}

/**
 * Lộ trình bàn của một chế độ; bàn cuối lặp lại cho tới hết giờ.
 * text: chữ ↔ nghĩa · audio: 2 → 4 → 6 → 8 thẻ loa · down: thẻ úp 12 thẻ → 16 thẻ → xem trước ngắn hơn.
 * @returns {Array<{pairs:number, audio:number, down:boolean, peekMs:number, label:string}>}
 */
export function buildLevels(mode) {
  const L = (pairs, audio, down, peekMs, label) => ({ pairs, audio, down, peekMs, label });
  switch (normalizeMatchMode(mode)) {
    case 'audio':
      return [
        L(8, 2, false, 0, '2 thẻ loa, chạm để nghe'),
        L(8, 4, false, 0, '4 thẻ loa'),
        L(8, 6, false, 0, '6 thẻ loa'),
        L(8, 8, false, 0, 'Toàn thẻ loa')
      ];
    case 'down':
      return [
        L(6, 0, true, 2500, 'Thẻ úp, xem trước 2,5 giây'),
        L(8, 0, true, 2000, 'Thẻ úp 16 thẻ, xem trước 2 giây'),
        L(8, 0, true, 1200, 'Thẻ úp, xem trước 1,2 giây')
      ];
    default:
      return [L(8, 0, false, 0, 'Ghép thẻ chữ Anh ↔ nghĩa Việt')];
  }
}

/** Bàn thứ `round` (bắt đầu từ 1): quá cuối danh sách thì lặp bàn cuối. */
export function levelFor(round, levels) {
  const i = Math.min(Math.max(1, Math.floor(round)) - 1, levels.length - 1);
  return levels[i];
}

/** Hệ số điểm: cứ 3 cặp liên tiếp thêm một bậc, tối đa MAX_MULTIPLIER. */
export function comboMultiplier(combo) {
  return Math.min(MAX_MULTIPLIER, 1 + Math.floor(Math.max(0, combo) / 3));
}

/** Điểm của cặp vừa ghép, `combo` tính cả cặp này. */
export function pairPoints(combo) {
  return PAIR_POINTS * comboMultiplier(combo);
}

/** Phần thưởng nhận được đúng lúc chuỗi đạt mốc (null nếu không). */
/** Giây thưởng khi chuỗi ghép đúng chạm mốc 5, 10, 15… (0 nếu không). */
export function comboTimeBonus(combo) {
  return combo > 0 && combo % COMBO_BONUS_EVERY === 0 ? COMBO_BONUS_SECONDS : 0;
}

export function powerEarned(combo) {
  if (combo === FREEZE_AT_COMBO) return 'freeze';
  if (combo === HINT_AT_COMBO) return 'hint';
  return null;
}

/**
 * Chia thẻ cho một bàn. Mỗi từ ra hai thẻ: thẻ "từ" (chữ Anh hoặc loa) và thẻ "gợi" (nghĩa Việt).
 * @param {Array<{id:number, word:string}>} words đúng `level.pairs` từ khác nhau
 * @param {ReturnType<typeof levelFor>} level
 * @param {() => number} rng
 * @returns {Array<{key:string, wordId:number, side:'word'|'clue', kind:'en'|'audio'|'vi'}>}
 */
export function dealTiles(words, level, rng = Math.random) {
  const tiles = [];
  words.forEach((w, i) => {
    tiles.push({ key: `${w.id}-w`, wordId: w.id, side: 'word', kind: i < level.audio ? 'audio' : 'en' });
    tiles.push({ key: `${w.id}-c`, wordId: w.id, side: 'clue', kind: 'vi' });
  });
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles;
}

const faceKey = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Rút tối đa `n` từ từ cuối `deck` cho một bàn, bỏ qua từ có chữ Anh hoặc nghĩa (đúng chữ thẻ hiện,
 * không phân biệt hoa thường) trùng với từ đã rút: "after"(4) và "after"(391) cùng bàn thì hai thẻ nghĩa
 * giống hệt nhau mà chỉ một cặp được tính đúng. Từ bị bỏ qua ở lại bộ bài cho bàn sau.
 * @template T
 * @param {T[]} deck
 * @param {number} n
 * @param {(w: T) => [string, string]} faces chữ thẻ "từ" và thẻ "gợi"
 * @returns {{ words: T[], rest: T[] }}
 */
export function takeDistinctWords(deck, n, faces) {
  const words = [];
  const taken = new Set();
  const used = [new Set(), new Set()];
  for (let i = deck.length - 1; i >= 0 && words.length < n; i--) {
    const keys = faces(deck[i]).map(faceKey);
    if (keys.some((k, side) => used[side].has(k))) continue;
    keys.forEach((k, side) => used[side].add(k));
    words.push(deck[i]);
    taken.add(i);
  }
  return { words, rest: deck.filter((_, i) => !taken.has(i)) };
}

/** Hai thẻ là một cặp: cùng từ, khác phía (một thẻ "từ", một thẻ "gợi"). */
export function isPair(a, b) {
  return !!a && !!b && a.wordId === b.wordId && a.side !== b.side;
}

/** Chỉ tính xếp hạng khi chơi đủ: mọi từ, mọi chặng (cùng đề cho mọi người). Mỗi chế độ có bảng riêng. */
export function isRankedMatch({ stage, status } = {}) {
  return stage === 'all' && status === 'all';
}
