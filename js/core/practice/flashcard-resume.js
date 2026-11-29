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

const sameIds = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Ôn Hôm Nay sau khi đăng nhập / sync xong: danh sách đến hạn có thể đổi (cloud thêm hoặc bớt từ).
 * Chưa chạm thẻ nào (thẻ đầu, chưa lật) → lấy hẳn danh sách mới. Đang xem dở → giữ các thẻ đã qua
 * và thẻ đang xem (kể cả đang lật), chỉ thay phần phía sau bằng các từ đến hạn chưa có ở đó.
 * Đang ở màn hoàn thành → giữ danh sách (màn đó tự đọc lại số từ còn đến hạn).
 * @param {number[]} currentIds danh sách đang học
 * @param {number[]} freshIds danh sách đến hạn vừa lọc lại
 * @param {{ index?: number, flipped?: boolean, completed?: boolean }} [view] vị trí người học
 * @returns {{ ids: number[], changed: boolean, restart: boolean }}
 *   restart: vẽ lại từ thẻ đầu; changed=false thì không cần làm gì với danh sách
 */
export function refreshDueList(currentIds, freshIds, { index = 0, flipped = false, completed = false } = {}) {
  const current = [...(currentIds || [])];
  const fresh = [...(freshIds || [])];
  if (completed) return { ids: current, changed: false, restart: false };
  const untouched = current.length === 0 || (index <= 0 && !flipped);
  if (untouched) return { ids: fresh, changed: !sameIds(current, fresh), restart: true };
  const head = current.slice(0, Math.min(index, current.length - 1) + 1);
  const seen = new Set(head);
  const ids = [...head, ...fresh.filter((id) => !seen.has(id))];
  return { ids, changed: !sameIds(current, ids), restart: false };
}
