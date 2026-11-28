// ==========================================================================
// MYENGLISHLIB - THEME CONTROLLER & COLOR PALETTES
// Supports: Ocean Blue, Chamomile, Greenish, Xám Đen, Purplish, Peach, Rose Đỏ, Hồng San Hô, Kem Be, Cam Pastel
// Persists selection via localStorage and synchronizes across all pages
// ==========================================================================

import { eventBus, EVENTS } from '../utils/event-bus.js';
import { registerDropdown, openDropdown, closeDropdown } from './dropdowns.js';

const THEME_PICKER_DROPDOWN_ID = 'theme-picker';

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
  eventBus.emit(EVENTS.THEME_CHANGED, { theme: targetTheme });
}

export function getCurrentTheme() {
  return normalizeThemeId(localStorage.getItem(THEME_STORAGE_KEY));
}

function updateActiveThemeSwatches(activeThemeId) {
  const activeThemeObj = THEMES.find(t => t.id === activeThemeId) || THEMES[0];

  document.querySelectorAll('.theme-option-chip').forEach(chip => {
    const isCurrent = chip.getAttribute('data-theme-id') === activeThemeId;
    chip.classList.toggle('active', isCurrent);
    chip.setAttribute('aria-checked', isCurrent ? 'true' : 'false');
  });

  document.querySelectorAll('.theme-current-dot').forEach(dot => {
    dot.style.backgroundColor = activeThemeObj.dotBg;
  });
}

// Build the theme selector HTML component
function createThemeSelectorHTML(currentTheme) {
  return `
    <div class="auth-theme-section">
      <div class="auth-theme-header">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor"></path>
        </svg>
        <span>Màu Chủ Đạo</span>
      </div>
      <div class="theme-options-grid" role="radiogroup" aria-label="Chọn màu chủ đạo của website">
        ${THEMES.map(t => {
    const isActive = t.id === currentTheme;
    return `
            <button type="button"
                    class="theme-option-chip ${isActive ? 'active' : ''}"
                    data-theme-id="${t.id}"
                    role="radio"
                    aria-checked="${isActive ? 'true' : 'false'}"
                    title="${t.name} (${t.sub})">
              <span class="theme-color-preview" style="background-color: ${t.dotBg};"></span>
              <span class="theme-option-name">${t.name}</span>
            </button>
          `;
  }).join('')}
      </div>
    </div>
  `;
}

// Inject theme selector into auth widget dropdown & quick toggle in header
function setupThemeUI() {
  const currentTheme = getCurrentTheme();
  const activeThemeObj = THEMES.find(t => t.id === currentTheme) || THEMES[0];

  // 1. Inject quick toggle into .header-auth (accessible for both guests and logged-in users)
  const headerAuth = document.querySelector('.header-auth');
  if (headerAuth && !headerAuth.querySelector('.header-theme-picker')) {
    const picker = document.createElement('div');
    picker.className = 'header-theme-picker';
    picker.innerHTML = `
      <button type="button" class="header-theme-btn" id="header-theme-toggle-btn" title="Đổi màu chủ đạo" aria-label="Đổi màu chủ đạo" aria-haspopup="true" aria-expanded="false">
        <span class="theme-current-dot" style="background-color: ${activeThemeObj.dotBg};"></span>
        <span>Màu sắc</span>
      </button>
      <div class="header-theme-dropdown" role="menu">
        <div class="auth-theme-header" style="padding: 2px 4px 8px; margin-bottom: 6px; border-bottom: 1px solid var(--theme-subtle-border);">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor"></path>
          </svg>
          <span>Màu Chủ Đạo</span>
        </div>
        <div class="theme-options-grid" role="radiogroup" aria-label="Chọn màu chủ đạo của website">
          ${THEMES.map(t => {
      const isActive = t.id === currentTheme;
      return `
              <button type="button"
                      class="theme-option-chip ${isActive ? 'active' : ''}"
                      data-theme-id="${t.id}"
                      role="radio"
                      aria-checked="${isActive ? 'true' : 'false'}"
                      title="${t.name} (${t.sub})">
                <span class="theme-color-preview" style="background-color: ${t.dotBg};"></span>
                <span class="theme-option-name">${t.name}</span>
              </button>
            `;
    }).join('')}
        </div>
      </div>
    `;
    headerAuth.insertBefore(picker, headerAuth.firstChild);

    // Toggle dropdown — outside click / Escape / "close the others" go through dropdowns.js
    const toggleBtn = picker.querySelector('#header-theme-toggle-btn');
    if (toggleBtn) {
      const setPickerOpen = (open) => {
        picker.classList.toggle('is-open', open);
        toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      registerDropdown({
        id: THEME_PICKER_DROPDOWN_ID,
        root: picker,
        isOpen: () => picker.classList.contains('is-open'),
        open: () => setPickerOpen(true),
        close: () => setPickerOpen(false)
      });
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (picker.classList.contains('is-open')) {
          setPickerOpen(false);
        } else {
          openDropdown(THEME_PICKER_DROPDOWN_ID);
        }
      });
    }
  }

  // 2. Theme section inside the user widget's .auth-dropdown-menu.
  // Preferred: the header markup already has an empty <div class="auth-theme-section"></div>
  // placeholder at the right spot (above #authDropdownRankLink) — we fill it.
  // Fallback: inject it before the rank link / logout button.
  const authDropdowns = document.querySelectorAll('.auth-dropdown-menu');
  authDropdowns.forEach(dropdown => {
    const existing = dropdown.querySelector('.auth-theme-section');
    if (existing && existing.querySelector('.theme-options-grid')) return;

    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = createThemeSelectorHTML(currentTheme);
    const section = tempDiv.firstElementChild;

    if (existing) {
      existing.replaceWith(section);
      return;
    }
    const targetEl = dropdown.querySelector('#authDropdownRankLink') || dropdown.querySelector('#auth-logout-btn');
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
        // Close header theme dropdown if open
        closeDropdown(THEME_PICKER_DROPDOWN_ID);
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
