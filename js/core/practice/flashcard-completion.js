// ==========================================================================
// MYENGLISHLIB - THẺ NHỚ: NÚT CHÍNH Ở MÀN HOÀN THÀNH (pure)
// Chặng: luôn mời làm Bài Kiểm Tra của chặng. Ôn Hôm Nay: chấm xong thì từ rời danh sách
// đến hạn, nên bài kiểm tra ôn (mode=srs) chỉ có nghĩa khi còn từ đến hạn; hết thì về
// Tiến Trình (nếu không, bài kiểm tra chỉ mở modal "Không có từ nào cần ôn hôm nay!").
// ==========================================================================

import { SRS_STAGE_KEY } from './flashcard-resume.js';

/**
 * @param {string|number} stageKey '1'..'10' hoặc 'srs'
 * @param {number} stillDue số từ vẫn đến hạn lúc vẽ màn hoàn thành (chỉ dùng cho 'srs')
 * @returns {{ kind: 'test'|'home', label: string, href: string }}
 */
export function flashcardCompletionAction(stageKey, stillDue = 0) {
  const key = String(stageKey);
  if (key !== SRS_STAGE_KEY) {
    return { kind: 'test', label: 'Làm Bài Kiểm Tra', href: `test.html?stage=${encodeURIComponent(key)}` };
  }
  return Number(stillDue) > 0
    ? { kind: 'test', label: 'Làm Bài Kiểm Tra', href: 'test.html?mode=srs&autostart=1' }
    : { kind: 'home', label: 'Về Tiến Trình', href: 'index.html' };
}
