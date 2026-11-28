// ==========================================================================
// MYENGLISHLIB - NAVBAR INTERACTIONS
// Handles nav dropdown toggle (outside click / ESC via js/components/dropdowns.js)
// and the mobile bottom nav
// ==========================================================================

// Loaded as a classic `<script defer>`, so no static import: use the shared
// manager from js/components/dropdowns.js (window.MyDropdowns, set when a module
// such as theme.js imported it) or load it with a dynamic import.
function loadDropdownManager() {
  if (window.MyDropdowns) return Promise.resolve(window.MyDropdowns);
  return import('./dropdowns.js');
}

function initNavbar() {
  const dropdowns = document.querySelectorAll('.nav-dropdown');
  if (!dropdowns.length) return;

  loadDropdownManager().then(manager => {
    dropdowns.forEach((dropdown, index) => {
      const btn = dropdown.querySelector('.nav-dropdown-btn');
      if (!btn) return;

      const id = `nav-dropdown-${index}`;
      const setOpen = (open) => {
        dropdown.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };

      // Outside click blurs the button, Escape returns focus to it
      manager.registerDropdown({
        id,
        root: dropdown,
        isOpen: () => dropdown.classList.contains('is-open'),
        open: () => setOpen(true),
        close: (reason) => {
          setOpen(false);
          if (reason === 'outside') btn.blur();
          else if (reason === 'escape') btn.focus();
        }
      });

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (dropdown.classList.contains('is-open')) {
          setOpen(false);
          btn.blur();
        } else {
          // Chỉ 1 dropdown tại 1 thời điểm
          manager.openDropdown(id);
        }
      });

      // Close dropdown when any item inside is clicked
      dropdown.querySelectorAll('.dropdown-item').forEach(item => {
        item.addEventListener('click', () => {
          setOpen(false);
          btn.blur();
        });
      });
    });
  }).catch(err => console.error('Navbar: cannot load dropdown manager', err));
}

// ==========================================================================
// MOBILE BOTTOM NAVIGATION BAR
// Inject bottom nav vào body, clone links từ header-nav với icons
// ==========================================================================

const BOTTOM_NAV_ICONS = {
  'index.html':       `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
  'leaderboard.html': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>`,
  'dictionary.html':  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  'flashcard.html':   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`,
  'test.html':        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  'mistakes.html':    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`,
};

function injectMobileBottomNav() {
  // Tránh inject 2 lần
  if (document.querySelector('.header-nav-mobile-bottom')) return;

  const headerNav = document.querySelector('.header-nav');
  if (!headerNav) return;

  // Lấy current page
  const currentFile = window.location.pathname.split('/').pop() || 'index.html';

  // Tạo bottom nav container
  const bottomNav = document.createElement('nav');
  bottomNav.className = 'header-nav-mobile-bottom';
  bottomNav.setAttribute('aria-label', 'Bottom navigation');

  // Clone các link từ header-nav
  const links = headerNav.querySelectorAll('a.nav-tab-btn, .nav-tab-btn');
  links.forEach(link => {
    const href = link.getAttribute('href') || '#';
    const pageFile = href.split('/').pop() || 'index.html';
    
    // Lấy label text sạch, loại bỏ text của badge
    let label = '';
    link.childNodes.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        label += node.textContent;
      }
    });
    label = label.trim() || link.textContent.replace(/[0-9]/g, '').trim();

    const icon = BOTTOM_NAV_ICONS[pageFile] || '';
    const isMistakesTab = pageFile === 'mistakes.html';
    const mistakeBadgeHtml = isMistakesTab 
      ? `<span class="badge-mistakes-count nav-badge-auto-hide mobile-bottom-badge" style="display: none;">0</span>` 
      : '';

    const a = document.createElement('a');
    a.href = href;
    a.className = 'nav-tab-btn';
    if (pageFile === currentFile) a.classList.add('active');
    a.setAttribute('aria-label', label);
    a.innerHTML = `
      <div class="mobile-nav-icon-wrap">
        ${icon}
        ${mistakeBadgeHtml}
      </div>
      <span>${label}</span>
    `;

    bottomNav.appendChild(a);
  });

  document.body.appendChild(bottomNav);

  // Kích hoạt cập nhật số liệu cho badge vừa chèn
  try {
    import('../core/storage.js').then(m => {
      if (typeof m.updateHeaderStats === 'function') m.updateHeaderStats();
    }).catch(() => {});
  } catch (e) {}
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initNavbar();
    injectMobileBottomNav();
  });
} else {
  initNavbar();
  injectMobileBottomNav();
}
