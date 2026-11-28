// ==========================================================================
// MYENGLISHLIB - ERROR BOUNDARY COMPONENT
// Renders user-friendly fallback UI when network requests or operations fail
// ==========================================================================

import { escapeHtml } from '../utils/sanitize.js';
import { ICONS } from '../utils/icons.js';

/**
 * Render a standardized error card with a retry button inside a container.
 * @param {HTMLElement|string} container - Container element or selector
 * @param {Object} options
 * @param {string} [options.title] - Error heading
 * @param {string} [options.message] - Detailed explanation
 * @param {Function} [options.onRetry] - Callback invoked when clicking retry
 */
export function renderErrorBoundary(container, options = {}) {
  const target = typeof container === 'string' ? document.querySelector(container) : container;
  if (!target) return;

  const title = options.title || 'Không thể tải dữ liệu';
  const message = options.message || 'Đã có lỗi xảy ra khi tải dữ liệu từ máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.';
  const onRetry = options.onRetry;

  target.innerHTML = `
    <div class="error-boundary-card">
      <div class="error-boundary-icon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
      </div>
      <h3 class="error-boundary-title">${escapeHtml(title)}</h3>
      <p class="error-boundary-desc">${escapeHtml(message)}</p>
      ${onRetry ? `
        <button type="button" class="error-boundary-retry-btn" id="btnErrorBoundaryRetry">
          ${ICONS.refresh(15)}
          Thử lại
        </button>
      ` : ''}
    </div>
  `;

  if (onRetry) {
    const btn = target.querySelector('#btnErrorBoundaryRetry');
    if (btn) {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        onRetry();
      });
    }
  }
}
