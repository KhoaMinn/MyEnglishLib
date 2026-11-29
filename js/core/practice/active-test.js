// ==========================================================================
// Bài luyện đang lưu (localStorage 'myenglishlib_active_test', test-page.js):
// còn làm dở, đã xong (giữ kết quả cho F5) hay phải bỏ. Module thuần, test ở
// tests/active-test.test.js.
// ==========================================================================

export const ACTIVE_TEST_TTL_MS = 24 * 60 * 60 * 1000;

const NOT_SAVED_TYPES = new Set(['word-rain', 'match']); // game thời gian thực: không lưu để khôi phục

/**
 * Trạng thái của bản lưu.
 * - 'none': không có gì.
 * - 'unfinished': bài làm dở → khôi phục (F5) hoặc hỏi trước khi bỏ.
 * - 'finished': bài đã xong và trang được tải lại (F5 ở màn kết quả) → hiện lại đúng màn kết quả.
 * - 'discard': hỏng, định dạng cũ, quá 24 giờ, hoặc bài đã xong mà người học mở trang lại sau khi
 *   rời màn kết quả (như Sổ từ sai) → xoá.
 * @param {object|null} saved bản ghi đã JSON.parse
 * @param {{ now?: number, isReload?: boolean }} [opts]
 */
export function savedTestStatus(saved, { now = Date.now(), isReload = false } = {}) {
  if (saved === null || saved === undefined) return 'none';
  if (typeof saved !== 'object' || !saved.type || NOT_SAVED_TYPES.has(saved.type)) return 'discard';
  if (!saved.engineState || saved.engineState.v !== 2) return 'discard';
  if (saved.timestamp && now - saved.timestamp > ACTIVE_TEST_TTL_MS) return 'discard';
  if (saved.engineState.session?.result) return isReload ? 'finished' : 'discard';
  return 'unfinished';
}
