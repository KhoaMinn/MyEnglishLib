// ==========================================================================
// MYENGLISHLIB - BẢNG XẾP HẠNG MINI-GAME: QUYẾT ĐỊNH HIỂN THỊ (PURE)
// Bảng điểm riêng của từng mini-game (Mưa Từ, Ghép Cặp…), không phải Leaderboard.
// Hàm này chỉ quyết định hàng nào hiện, hạng, huy chương và có mời đăng nhập không;
// vẽ ở js/components/score-board.js. Import được trong Node thuần (test).
// ==========================================================================

export const SCORE_BOARD_LIMIT = 10;
export const SCORE_BOARD_TITLE = 'Bảng Xếp Hạng';

const DEFAULT_NAME = 'Học viên';

function toRow(entry, pos, isMe) {
  const name = String(entry?.displayName || '').trim() || DEFAULT_NAME;
  return {
    pos,
    medal: pos >= 1 && pos <= 3 ? pos : 0,
    name,
    photoURL: entry?.photoURL || '',
    score: Math.max(0, Math.floor(Number(entry?.score) || 0)),
    isMe
  };
}

/**
 * @param {{ top?: object[], player?: {uid, displayName?, photoURL?}|null, best?: number,
 *           rankInfo?: {rank:number}|null, limit?: number }} input
 *   top: các tài liệu điểm đã xếp giảm dần; best: kỷ lục của người chơi (đã gộp máy + mây);
 *   rankInfo: hạng của `best` (fetchRankInfo), chỉ dùng khi người chơi ngoài top.
 * @returns {{ rows: object[], self: object|null, empty: boolean, showLogin: boolean }}
 */
export function scoreBoardView({ top = [], player = null, best = 0, rankInfo = null, limit = SCORE_BOARD_LIMIT } = {}) {
  const list = (Array.isArray(top) ? top : []).slice(0, limit);
  const uid = player?.uid || null;
  const rows = list.map((u, i) => toRow(u, i + 1, !!uid && u?.uid === uid));
  const inTop = rows.some(r => r.isMe);
  const rank = Number(rankInfo?.rank);
  const self = uid && !inTop && best > 0 && Number.isInteger(rank) && rank > 0
    ? toRow({ ...player, score: best }, rank, true)
    : null;
  return { rows, self, empty: rows.length === 0, showLogin: !uid };
}

/** Tiêu đề bảng: "Bảng Xếp Hạng" + tên game (+ chế độ). */
export function scoreBoardTitle(...parts) {
  const sub = parts.map(p => String(p || '').trim()).filter(Boolean);
  return { main: SCORE_BOARD_TITLE, sub: sub.join(' · ') };
}
