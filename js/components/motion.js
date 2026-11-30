// ==========================================================================
// MYENGLISHLIB - HOẠT ẢNH: TIỆN ÍCH TRÌNH DUYỆT
// withViewTransition: chuyển câu/màn liền mạch (View Transitions API), trình
// duyệt cũ hoặc đã tắt "Chuyển Động Mượt" thì đổi ngay. countUp: số đếm lên rồi
// "đáp" xuống. CSS (keyframes, token lò xo) ở cuối css/style.css.
// ==========================================================================

import { motionOff } from './particles.js';
import { countValue } from '../core/motion/feedback.js';

/**
 * Chạy `update` (vẽ lại DOM) bên trong một View Transition nếu được.
 * Lưu ý: khi có transition, `update` chạy ở frame sau, không chạy ngay.
 */
export function withViewTransition(update) {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function' || motionOff()) {
    update();
    return;
  }
  try {
    const t = document.startViewTransition(update);
    t?.ready?.catch(() => {});          // transition bị bỏ (ví dụ trùng tên) vẫn cập nhật DOM
    t?.finished?.catch(() => {});
    replayTapsAfter(t);
  } catch (e) {
    update();
  }
}

const TAPPABLE = 'button, a[href], [role="button"], [role="switch"], [role="radio"], label';
const OLD_CARD_FADE_MS = 120; // = motionCardOut trong style.css: sau đó chỉ còn thấy câu mới

/**
 * Trong lúc View Transition chạy (~0.25s), trình duyệt dồn mọi cú chạm vào <html>
 * (`::view-transition { pointer-events: none }` không đổi được điều đó), nên chạm vào câu mới
 * bị nuốt. Giữ cú chạm cuối rơi vào <html> sau khi câu cũ đã mờ hẳn, rồi bấm lại đúng chỗ đó
 * khi chuyển xong. Chạm lúc câu cũ còn hiện (vd. chạm đúp "Tiếp Tục") vẫn bị bỏ, để không
 * bấm vào câu mới người học chưa thấy.
 */
function replayTapsAfter(t) {
  if (!t?.finished || !t.ready) return;
  const root = document.documentElement;
  let armedAt = Infinity;
  let tap = null;
  t.ready.then(() => { armedAt = performance.now() + OLD_CARD_FADE_MS; }, () => {});
  const onClick = (e) => {
    if (e.target === root && e.isTrusted && performance.now() >= armedAt) tap = { x: e.clientX, y: e.clientY };
  };
  document.addEventListener('click', onClick, true);
  const done = () => {
    document.removeEventListener('click', onClick, true);
    if (!tap) return;
    const el = document.elementFromPoint(tap.x, tap.y)?.closest(TAPPABLE);
    if (el && !el.disabled) el.click();
  };
  t.finished.then(done, done);
}

/**
 * Đếm `el` từ 0 lên `to` (số nguyên) trong `duration` ms, xong thì thêm class đáp xuống.
 * Không phải số hoặc đã tắt "Chuyển Động Mượt" thì hiện ngay.
 */
export function countUp(el, to, { duration = 900, landClass = 'is-landed', onDone } = {}) {
  const target = Number(to);
  const finish = () => {
    el.textContent = String(to);
    if (landClass) el.classList.add(landClass);
    if (typeof onDone === 'function') onDone();
  };
  if (!el || !Number.isFinite(target) || target <= 0 || motionOff() || typeof requestAnimationFrame !== 'function') {
    if (el) finish();
    return;
  }
  const start = performance.now();
  const tick = (now) => {
    el.textContent = String(countValue(0, target, now - start, duration));
    if (now - start < duration) requestAnimationFrame(tick);
    else finish();
  };
  el.textContent = '0';
  requestAnimationFrame(tick);
}

/**
 * Đưa nút/phản hồi vừa hiện vào vùng nhìn thấy (đã thấy thì không cuộn). Điện thoại: cuộn tới
 * ngay trên bottom nav nhờ `scroll-padding-bottom` của <html> (style.css). Gọi sau khi người học
 * trả lời / khay ghép đủ, không gọi khi khôi phục bài.
 */
export function revealInView(el) {
  if (!el || typeof el.scrollIntoView !== 'function') return;
  el.scrollIntoView({ block: 'nearest', behavior: motionOff() ? 'auto' : 'smooth' });
}

/** Câu mới: trang đã bị cuộn xuống (để thấy nút Tiếp theo) thì về đầu, đề bài hiện từ trên. */
export function scrollRunToTop() {
  if (typeof window === 'undefined' || window.scrollY <= 0) return;
  window.scrollTo({ top: 0, behavior: 'instant' });
}
