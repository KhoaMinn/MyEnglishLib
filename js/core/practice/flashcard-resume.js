// ==========================================================================
// MYENGLISHLIB - THẺ NHỚ: MỞ LẠI Ở THẺ NÀO (pure)
// Chặng có danh sách cố định (theo wordRange) nên vị trí đã lưu dùng lại được sau F5.
// Ôn Hôm Nay ('srs') lấy danh sách từ đến hạn lúc mở trang: chấm một từ là nó rời
// danh sách, nên vị trí cũ trỏ sai từ và cờ "đã xong" không còn đúng. Luôn mở từ đầu
// danh sách đến hạn hiện tại.
// ==========================================================================

export const SRS_STAGE_KEY = 'srs';

/** Chặng này có lưu vị trí học dở (và cờ đã xong) không? */
export function keepsFlashcardProgress(stageKey) {
  return String(stageKey) !== SRS_STAGE_KEY;
}

/**
 * @param {string|number} stageKey '1'..'10' hoặc 'srs'
 * @param {{ currentIndex?: number, isCompleted?: boolean }|null|undefined} saved vị trí đã lưu của chặng đó
 * @param {number} listLength số thẻ của danh sách vừa lọc
 * @returns {{ index: number, isCompleted: boolean }}
 */
export function flashcardStartPosition(stageKey, saved, listLength) {
  const start = { index: 0, isCompleted: false };
  if (!keepsFlashcardProgress(stageKey) || !saved || !(listLength > 0)) return start;
  const idx = Number(saved.currentIndex);
  const index = Number.isInteger(idx) && idx >= 0 && idx < listLength ? idx : 0;
  return { index, isCompleted: !!saved.isCompleted };
}
