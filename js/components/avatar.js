// ==========================================================================
// MYENGLISHLIB - AVATAR NGƯỜI DÙNG (COMPONENT DÙNG CHUNG)
// Ảnh Google nếu có, không thì vòng tròn chữ cái đầu. Ảnh lỗi (chặn, hết hạn) cũng lùi về
// chữ cái đầu qua bindAvatarFallback. CSS: .avatar / .avatar-fallback / .avatar.is-lg trong
// components.css; trang muốn cỡ khác thì thêm class riêng của trang (ví dụ .avatar-circle).
// Import được trong Node (không đụng DOM ở top level).
// ==========================================================================

import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';

/** Chữ cái đầu của tên, viết hoa; tên rỗng → "?". */
export function avatarInitial(name) {
  const s = String(name || '').trim();
  return s ? s.charAt(0).toUpperCase() : '?';
}

/**
 * @param {string} name
 * @param {string} [photoURL]
 * @param {string} [className]  class thêm (cỡ/viền riêng của trang), ví dụ 'is-lg'
 */
export function avatarHtml(name, photoURL, className = '') {
  const initial = escapeHtml(avatarInitial(name));
  const extra = className ? ` ${escapeHtml(className)}` : '';
  const url = sanitizeUrl(photoURL);
  return url
    ? `<img class="avatar${extra}" src="${escapeHtml(url)}" alt="" referrerpolicy="no-referrer" data-initial="${initial}">`
    : `<span class="avatar avatar-fallback${extra}">${initial}</span>`;
}

/** Gọi sau khi gắn HTML có avatar: ảnh nào tải lỗi thì đổi thành chữ cái đầu (giữ class thêm). */
export function bindAvatarFallback(root) {
  root?.querySelectorAll('img.avatar').forEach((img) => {
    const swap = () => {
      const span = document.createElement('span');
      span.className = `${img.className} avatar-fallback`;
      span.textContent = img.dataset.initial || '?';
      img.replaceWith(span);
    };
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) swap();
    else img.addEventListener('error', swap, { once: true });
  });
}
