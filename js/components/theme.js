// ==========================================================================
// MYENGLISHLIB - THEME CONTROLLER & COLOR PALETTES
// Supports: Ocean Blue, Chamomile, Greenish, Xám Đen, Purplish, Peach, Rose Đỏ, Hồng San Hô, Kem Be, Cam Pastel
// Persists selection via localStorage and synchronizes across all pages
// ==========================================================================

import { eventBus, EVENTS } from '../utils/event-bus.js';

export const THEMES = [
  {
    id: 'dusty-rose',
    name: 'Rose Đỏ',
    sub: 'Mặc định',
    color: '#d93850',
    dotBg: '#d93850'
  },
  {
    id: 'ocean',
    name: 'Xanh Biển',
    sub: 'Tươi mát',
    color: '#4786e3',
    dotBg: '#4786e3'
  },
  {
    id: 'chamomile',
    name: 'Chamomile',
    sub: 'Hoa Cúc',
    color: '#f4d063',
    dotBg: '#f4d063'
  },
  {
    id: 'greenish',
    name: 'Xanh Bơ',
    sub: 'Dịu mát',
    color: '#2ea664',
    dotBg: '#38b774'
  },
  {
    id: 'mint',
    name: 'Xám Đen',
    sub: 'Hiện đại',
    color: '#262d38',
    dotBg: '#3d4756'
  },
  {
    id: 'purplish',
    name: 'Tím Nhạt',
    sub: 'Thư giãn',
    color: '#7c5ce5',
    dotBg: '#9373f5'
  },
  {
    id: 'peach',
    name: 'Hồng Đào',
    sub: 'Ngọt ngào',
    color: '#e06853',
    dotBg: '#f37b67'
  },
  {
    id: 'coral-pink',
    name: 'Hồng San Hô',
    sub: 'Dịu dàng',
    color: '#ffb6af',
    dotBg: '#ffb6af'
  },
  {
    id: 'cream-sand',
    name: 'Kem Be',
    sub: 'Nhẹ nhàng',
    color: '#fae0c7',
    dotBg: '#fae0c7'
  },
  {
    id: 'apricot-orange',
    name: 'Cam Pastel',
    sub: 'Tươi tắn',
    color: '#fbc193',
    dotBg: '#fbc193'
  }
];

const THEME_STORAGE_KEY = 'myenglishlib_theme';
const DEFAULT_THEME_ID = 'dusty-rose';

function normalizeThemeId(themeId) {
  if (!themeId || themeId === 'default') return DEFAULT_THEME_ID;
  if (themeId === 'yellowish' || themeId === 'apricot') return 'chamomile';
  if (themeId === 'blue') return 'ocean';
  return themeId;
}

// Apply saved theme immediately before DOM fully loads to prevent flash
export function applyStoredTheme() {
  try {
    let saved = normalizeThemeId(localStorage.getItem(THEME_STORAGE_KEY));
    if (saved) {
      document.documentElement.setAttribute('data-theme', saved);
      updateThemeColorMeta(saved);
    }
  } catch (e) {
    console.error('Error applying theme from storage:', e);
  }
}

// Set active theme
export function setTheme(themeId) {
  let normalizedId = normalizeThemeId(themeId);
  const targetTheme = THEMES.some(t => t.id === normalizedId) ? normalizedId : DEFAULT_THEME_ID;

  document.documentElement.setAttribute('data-theme', targetTheme);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, targetTheme);
  } catch (e) {
    console.error('Error saving theme to storage:', e);
  }

  updateActiveThemeSwatches(targetTheme);
  updateThemeColorMeta(targetTheme);
  eventBus.emit(EVENTS.THEME_CHANGED, { theme: targetTheme });
}

// Màu thanh trạng thái / cửa sổ app đã cài (<meta name="theme-color"> ở partials/head.html)
function updateThemeColorMeta(themeId) {
  const theme = THEMES.find(t => t.id === themeId);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (theme && meta) meta.setAttribute('content', theme.color);
}

export function getCurrentTheme() {
  return normalizeThemeId(localStorage.getItem(THEME_STORAGE_KEY));
}

function updateActiveThemeSwatches(activeThemeId) {
  document.querySelectorAll('.theme-dot').forEach(dot => {
    const isCurrent = dot.getAttribute('data-theme-id') === activeThemeId;
    dot.classList.toggle('active', isCurrent);
    dot.setAttribute('aria-checked', isCurrent ? 'true' : 'false');
  });
  const name = THEMES.find(t => t.id === activeThemeId)?.name || '';
  document.querySelectorAll('.auth-theme-current').forEach(el => { el.textContent = name; });
}

// Mục Màu Chủ Đạo: một hàng chấm màu, tên màu đang chọn nằm cạnh tiêu đề.
// --dot là dữ liệu (màu của từng theme), không phải style trình bày.
function createThemeSelectorHTML(currentTheme) {
  const currentName = THEMES.find(t => t.id === currentTheme)?.name || '';
  return `
    <div class="auth-theme-section">
      <div class="auth-theme-header">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor"></path>
        </svg>
        <span>Màu Chủ Đạo</span>
        <span class="auth-theme-current">${currentName}</span>
      </div>
      <div class="theme-dot-row" role="radiogroup" aria-label="Chọn màu chủ đạo của website">
        ${THEMES.map(t => {
    const isActive = t.id === currentTheme;
    return `
            <button type="button"
                    class="theme-dot ${isActive ? 'active' : ''}"
                    data-theme-id="${t.id}"
                    role="radio"
                    aria-checked="${isActive ? 'true' : 'false'}"
                    aria-label="${t.name}"
                    title="${t.name}"
                    style="--dot: ${t.dotBg};"></button>`;
  }).join('')}
      </div>
    </div>
  `;
}

// Inject theme selector into auth widget dropdown
function setupThemeUI() {
  const currentTheme = getCurrentTheme();

  // Theme section inside the user widget's .auth-dropdown-menu.
  // Preferred: the header markup already has an empty <div class="auth-theme-section"></div>
  // placeholder at the right spot (above the logout button) — we fill it.
  // Fallback: inject it before the logout button.
  const authDropdowns = document.querySelectorAll('.auth-dropdown-menu');
  authDropdowns.forEach(dropdown => {
    const existing = dropdown.querySelector('.auth-theme-section');
    if (existing && existing.querySelector('.theme-dot-row')) return;

    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = createThemeSelectorHTML(currentTheme);
    const section = tempDiv.firstElementChild;

    if (existing) {
      existing.replaceWith(section);
      return;
    }
    const targetEl = dropdown.querySelector('#auth-logout-btn');
    if (targetEl) {
      dropdown.insertBefore(section, targetEl);
    } else {
      dropdown.appendChild(section);
    }
  });

  // Handle swatch clicks across document (event delegation)
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-theme-id]');
    if (chip) {
      const themeId = chip.getAttribute('data-theme-id');
      if (themeId) {
        setTheme(themeId);
      }
    }
  });
}

// Self-invoking initial application
applyStoredTheme();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupThemeUI);
} else {
  setupThemeUI();
}
