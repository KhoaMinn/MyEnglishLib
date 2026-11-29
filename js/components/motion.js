// ==========================================================================
// MYENGLISHLIB - HOẠT ẢNH: TIỆN ÍCH TRÌNH DUYỆT
// withViewTransition: chuyển câu/màn liền mạch (View Transitions API), trình
// duyệt cũ hoặc máy "giảm chuyển động" thì đổi ngay. countUp: số đếm lên rồi
// "đáp" xuống. CSS (keyframes, token lò xo) ở cuối css/style.css.
// ==========================================================================

import { prefersReducedMotion } from './particles.js';

/**
 * Chạy `update` (vẽ lại DOM) bên trong một View Transition nếu được.
 * Lưu ý: khi có transition, `update` chạy ở frame sau, không chạy ngay.
 */
export function withViewTransition(update) {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    update();
    return;
  }
  try {
    const t = document.startViewTransition(update);
    t?.ready?.catch(() => {});          // transition bị bỏ (ví dụ trùng tên) vẫn cập nhật DOM
    t?.finished?.catch(() => {});
  } catch (e) {
    update();
  }
}

/**
 * Đếm `el` từ 0 lên `to` (số nguyên) trong `duration` ms, xong thì thêm class đáp xuống.
 * Không phải số hoặc máy "giảm chuyển động" thì hiện ngay.
 */
export function countUp(el, to, { duration = 900, landClass = 'is-landed', onDone } = {}) {
  const target = Number(to);
  const finish = () => {
    el.textContent = String(to);
    if (landClass) el.classList.add(landClass);
    if (typeof onDone === 'function') onDone();
  };
  if (!el || !Number.isFinite(target) || target <= 0 || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    if (el) finish();
    return;
  }
  const start = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - k, 3);
    el.textContent = String(Math.round(target * eased));
    if (k < 1) requestAnimationFrame(tick);
    else finish();
  };
  el.textContent = '0';
  requestAnimationFrame(tick);
}
