// ==========================================================================
// MYENGLISHLIB - UNIFIED NOTIFICATION MODAL & TOAST SYSTEM
// Modern, accessible pop-up alerts & toast notifications
// ==========================================================================

import { escapeHtml } from '../utils/sanitize.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { createModalQueue } from './modal-queue.js';

// Modal xếp hàng FIFO: mở modal thứ hai khi modal đầu còn hiện sẽ chờ tới lượt,
// mọi promise đều settle đúng một lần (xem modal-queue.js).
const modalQueue = createModalQueue(presentModal, {
  onError: (err) => console.error('Lỗi hiển thị modal thông báo:', err)
});

// Modal hiện ngay sau khi modal trước đóng bỏ qua thao tác người dùng trong khoảng
// ngắn này, để cú nhấp đúp / phím Esc lặp không đóng nhầm modal kế tiếp.
const QUEUED_INPUT_GUARD_MS = 300;
let _ignoreInputUntil = 0;

function closeByUser(confirmed) {
  if (Date.now() < _ignoreInputUntil) return false;
  closeNotificationModal(confirmed);
  return true;
}

// Tự động lắng nghe sự kiện lỗi tải từ vựng trên toàn hệ thống
eventBus.on(EVENTS.DATA_LOAD_ERROR, () => {
  showToast({
    message: 'Không thể kết nối máy chủ để tải từ vựng. Đang ở chế độ ngoại tuyến.',
    type: 'error',
    duration: 5000
  });
});

const ICONS_MAP = {
  warning: `
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
      <line x1="12" y1="9" x2="12" y2="13"></line>
      <line x1="12" y1="17" x2="12.01" y2="17"></line>
    </svg>
  `,
  error: `
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="15" y1="9" x2="9" y2="15"></line>
      <line x1="9" y1="9" x2="15" y2="15"></line>
    </svg>
  `,
  info: `
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="12" y1="16" x2="12" y2="12"></line>
      <line x1="12" y1="8" x2="12.01" y2="8"></line>
    </svg>
  `,
  success: `
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <polyline points="9 12 11 14 15 10"></polyline>
    </svg>
  `
};

/**
 * Ensure the singleton modal container exists in DOM.
 */
function getOrCreateModalElement() {
  let modal = document.getElementById('appNotificationModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'appNotificationModal';
    modal.className = 'app-notification-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'alertdialog');
    modal.style.display = 'none';

    modal.innerHTML = `
      <div class="app-notification-card" id="appNotificationCard" role="document">
        <div class="app-notification-icon-wrap" id="appNotificationIconWrap"></div>
        <h3 class="app-notification-title" id="appNotificationTitle"></h3>
        <p class="app-notification-desc" id="appNotificationDesc"></p>
        <div class="app-notification-content" id="appNotificationContent" hidden></div>
        <div class="app-notification-actions" id="appNotificationActions">
          <button type="button" class="btn-3d-secondary" id="btnAppNotificationSecondary" style="display: none;"></button>
          <button type="button" class="btn-primary-3d" id="btnAppNotificationPrimary">Đã Hiểu</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // Close on backdrop click
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeByUser(false);
      }
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.style.display === 'flex') {
        closeByUser(false);
      }
    });
  }
  return modal;
}

/**
 * Close active notification modal; the next queued modal (if any) shows right after.
 * @param {boolean} confirmed - Whether user confirmed or cancelled/dismissed
 */
export function closeNotificationModal(confirmed = false) {
  const modal = document.getElementById('appNotificationModal');
  if (modal) {
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  }
  modalQueue.closeCurrent(confirmed);
}

/**
 * Display a high-visibility modal notification pop-up.
 * @param {Object} options
 * @param {string} [options.title] - Modal title
 * @param {string} options.message - Message body
 * @param {'warning'|'error'|'info'|'success'} [options.type='warning'] - Alert tone
 * @param {string} [options.confirmText='Đã Hiểu'] - Label for primary button
 * @param {Function} [options.onConfirm] - Callback on confirm
 * @param {string} [options.secondaryText] - Label for secondary button (if any)
 * @param {Function} [options.onSecondary] - Callback on secondary action
 * @param {string} [options.iconHtml] - SVG thay icon theo `type` (icon trần; màu do `iconClass`)
 * @param {string} [options.iconClass] - Class màu của icon riêng (ví dụ 'is-gift')
 * @param {string} [options.contentHtml] - HTML đã escape, nằm giữa mô tả và nút (ví dụ wordListHtml)
 * @param {(root: HTMLElement, target: EventTarget) => void} [options.onContentClick] - Bấm trong khối contentHtml
 * @returns {Promise<boolean>} Resolves true if confirmed, false if cancelled/closed.
 *   If another modal is showing, this one waits in a FIFO queue until it is closed.
 */
export function showNotificationModal({
  title = 'Thông báo',
  message = '',
  type = 'warning',
  confirmText = 'Đã Hiểu',
  onConfirm = null,
  secondaryText = '',
  onSecondary = null,
  iconHtml = '',
  iconClass = '',
  contentHtml = '',
  onContentClick = null
}) {
  return modalQueue.enqueue({
    title, message, type, confirmText, onConfirm, secondaryText, onSecondary,
    iconHtml, iconClass, contentHtml, onContentClick
  });
}

/**
 * Render one queued modal into the singleton DOM element (called by the queue
 * when it is this modal's turn).
 */
function presentModal({
  title, message, type, confirmText, onConfirm, secondaryText, onSecondary,
  iconHtml = '', iconClass = '', contentHtml = '', onContentClick = null
}, { queued }) {
  const modal = getOrCreateModalElement();
  const iconWrap = modal.querySelector('#appNotificationIconWrap');
  const titleEl = modal.querySelector('#appNotificationTitle');
  const descEl = modal.querySelector('#appNotificationDesc');
  const primaryBtn = modal.querySelector('#btnAppNotificationPrimary');
  const secondaryBtn = modal.querySelector('#btnAppNotificationSecondary');

  // Setup icon and classes
  const validTypes = ['warning', 'error', 'info', 'success'];
  const currentType = validTypes.includes(type) ? type : 'warning';

  iconWrap.className = `app-notification-icon-wrap ${iconHtml && iconClass ? iconClass : `is-${currentType}`}`;
  iconWrap.innerHTML = iconHtml || ICONS_MAP[currentType] || ICONS_MAP.warning;

  titleEl.textContent = title;
  descEl.textContent = message;
  descEl.hidden = !message;

  // Khối nội dung tuỳ chọn (danh sách từ…): vẽ lại mỗi lần, modal kế không còn nội dung cũ
  const contentEl = modal.querySelector('#appNotificationContent');
  contentEl.innerHTML = contentHtml || '';
  contentEl.hidden = !contentHtml;
  contentEl.onclick = contentHtml && typeof onContentClick === 'function'
    ? (e) => { if (Date.now() >= _ignoreInputUntil) onContentClick(contentEl, e.target); }
    : null;

  // Primary action button
  primaryBtn.textContent = confirmText;
  primaryBtn.className = `btn-primary-3d app-modal-btn is-${currentType}`;

  primaryBtn.onclick = () => {
    if (!closeByUser(true)) return;
    if (typeof onConfirm === 'function') onConfirm();
  };

  // Optional secondary button
  if (secondaryText) {
    secondaryBtn.style.display = 'inline-flex';
    secondaryBtn.textContent = secondaryText;
    secondaryBtn.onclick = () => {
      if (!closeByUser(false)) return;
      if (typeof onSecondary === 'function') onSecondary();
    };
  } else {
    secondaryBtn.style.display = 'none';
    secondaryBtn.onclick = null;
  }

  // Modal có contentHtml thường mở từ một nút ngay dưới ngón tay: chạm thứ hai của cú chạm đúp
  // không được bấm vào nút/danh sách vừa hiện (cùng khoảng chờ với modal xếp hàng)
  _ignoreInputUntil = (queued || contentHtml) ? Date.now() + QUEUED_INPUT_GUARD_MS : 0;

  // Show modal
  modal.style.display = 'flex';
  modal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');

  // Auto-focus primary button
  setTimeout(() => {
    primaryBtn.focus();
  }, 50);
}

/**
 * Singleton Toast container element
 */
function getOrCreateToastContainer() {
  let container = document.getElementById('appToastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'appToastContainer';
    container.className = 'app-toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  return container;
}

/**
 * Display a non-intrusive floating toast notification.
 * @param {Object} options
 * @param {string} options.message - Toast message
 * @param {'info'|'warning'|'error'|'success'} [options.type='info'] - Tone
 * @param {number} [options.duration=3500] - Duration in ms before dismissing
 */
export function showToast({ message, type = 'info', duration = 3500 }) {
  if (!message) return;
  const container = getOrCreateToastContainer();

  const toast = document.createElement('div');
  const validTypes = ['warning', 'error', 'info', 'success'];
  const currentType = validTypes.includes(type) ? type : 'info';
  toast.className = `app-toast is-${currentType}`;

  toast.innerHTML = `
    <span class="app-toast-icon">${ICONS_MAP[currentType] || ICONS_MAP.info}</span>
    <span class="app-toast-message">${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);

  // Auto remove after duration
  setTimeout(() => {
    toast.classList.add('is-hiding');
    toast.addEventListener('animationend', () => {
      toast.remove();
    });
  }, duration);
}
