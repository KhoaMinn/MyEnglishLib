// ==========================================================================
// MODAL QUEUE — hàng đợi FIFO thuần (không DOM) cho notification modal.
// Mỗi lần enqueue trả về một Promise<boolean> chỉ settle đúng một lần:
// true = xác nhận, false = huỷ/đóng (hoặc present() ném lỗi).
// ==========================================================================

/**
 * @param {(options: object, meta: { queued: boolean }) => void} present
 *   Hiển thị modal cho một mục. Khi modal đóng, gọi `queue.closeCurrent(confirmed)`.
 *   `meta.queued` = true nếu mục này phải chờ modal khác đóng trước.
 * @param {{ onError?: (err: unknown) => void }} [hooks]
 */
export function createModalQueue(present, { onError } = {}) {
  const pending = [];
  let current = null;

  function pump() {
    while (!current && pending.length) {
      const item = pending.shift();
      current = item;
      try {
        present(item.options, { queued: item.queued });
      } catch (err) {
        // present() có thể đã tự đóng mục này (và mở mục kế) trước khi ném lỗi.
        if (current === item) {
          current = null;
          item.resolve(false);
        }
        if (onError) onError(err);
      }
    }
  }

  /** Xếp một modal vào hàng đợi; hiện ngay nếu đang rảnh. */
  function enqueue(options) {
    return new Promise((resolve) => {
      pending.push({ options, resolve, queued: current !== null || pending.length > 0 });
      pump();
    });
  }

  /**
   * Đóng modal đang hiện: resolve promise của nó rồi hiện mục kế tiếp.
   * @returns {boolean} false nếu không có modal nào đang hiện (không làm gì).
   */
  function closeCurrent(confirmed = false) {
    if (!current) return false;
    const item = current;
    current = null;
    item.resolve(Boolean(confirmed));
    pump();
    return true;
  }

  return {
    enqueue,
    closeCurrent,
    get isActive() { return current !== null; },
    get size() { return pending.length + (current ? 1 : 0); }
  };
}
