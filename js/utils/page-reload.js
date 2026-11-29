/** Trang được mở bằng F5 / tải lại (không phải bấm link, mở mới hay Back). */
export function isPageReload() {
  try {
    return performance.getEntriesByType('navigation')[0]?.type === 'reload';
  } catch (e) {
    return false;
  }
}
