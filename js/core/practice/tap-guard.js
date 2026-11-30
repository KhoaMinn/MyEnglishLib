// ==========================================================================
// MYENGLISHLIB - TAP GUARD (chống chạm đúp trả lời hộ)
// Trên điện thoại, chạm đúp nút "Luyện Lại" / "Ôn lại" / "Câu Tiếp Theo" làm câu
// mới hiện ngay dưới ngón tay, và cú chạm thứ hai rơi vào đáp án A (ghi sai oan).
// Câu vừa hiện thì bỏ qua chạm thật trong một khoảng ngắn — không ai đọc xong câu
// và chọn đáp án nhanh vậy. Click giả lập (el.click(), test) không bị chặn.
// Thuần, không đụng DOM: import được trong Node.
// ==========================================================================

/** Khoảng bỏ qua chạm sau khi câu mới hiện (ms). Lớn hơn khoảng giữa hai lần chạm đúp. */
export const ANSWER_TAP_GUARD_MS = 400;

/**
 * @param {{ ms?: number, now?: () => number }} [opts]
 * @returns {{ arm(): void, reset(): void, blocks(event?: { isTrusted?: boolean }): boolean }}
 *   arm() khi vừa vẽ câu mới; blocks(event) = true thì handler đáp án bỏ qua cú chạm.
 */
export function createTapGuard({ ms = ANSWER_TAP_GUARD_MS, now = () => Date.now() } = {}) {
  let until = 0;
  return {
    arm() { until = now() + ms; },
    reset() { until = 0; },
    blocks(event) {
      if (event && event.isTrusted === false) return false;
      return now() < until;
    }
  };
}
