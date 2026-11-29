// ==========================================================================
// MYENGLISHLIB - THẺ NHỚ: THAO TÁC NÀO ĐƯỢC GHI VÀO TIẾN ĐỘ (pure)
// Một thẻ chỉ tính (Đã học, Mục tiêu hôm nay, tiến độ chặng) khi người học thật sự thấy
// mặt sau (lật thẻ) hoặc tự chấm Chưa Nhớ / Đã Nhớ. Bấm Tiếp Theo / Quay Lại qua thẻ chưa
// lật không ghi gì (GLOSSARY "Đã học").
// ==========================================================================

/**
 * @param {'flip'|'next'|'prev'|'remembered'|'forgot'} action thao tác trên thẻ hiện tại
 * @param {{ showingBack?: boolean, viewCounted?: boolean }} [card]
 *   showingBack: sau thao tác lật, thẻ đang ở mặt sau; viewCounted: thẻ này đã ghi 'view' rồi
 * @returns {'view'|'correct'|'wrong'|null} outcome cho recordWordInteraction, null = không ghi
 */
export function flashcardOutcome(action, { showingBack = false, viewCounted = false } = {}) {
  if (action === 'remembered') return 'correct';
  if (action === 'forgot') return 'wrong';
  if (action === 'flip') return showingBack && !viewCounted ? 'view' : null;
  return null;
}
