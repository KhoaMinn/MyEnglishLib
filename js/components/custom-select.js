/**
 * ==========================================================================
 * MYENGLISHLIB - CUSTOM DROPDOWN COMPONENT
 * Replaces native HTML <select class="custom-select"> and <option> with a
 * modern, accessible, custom-styled dropdown synchronized with Mochi Design System.
 * ==========================================================================
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CustomSelect = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SVG_CHEVRON = `
    <svg class="custom-dropdown-arrow-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;

  const SVG_CHECK = `
    <svg class="custom-dropdown-check-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"></polyline>
    </svg>
  `;

  /**
   * Close all active custom select dropdowns
   */
  function closeAllDropdowns(exceptWrapper = null) {
    document.querySelectorAll('.custom-select-wrapper.is-open').forEach(wrapper => {
      if (wrapper !== exceptWrapper) {
        wrapper.classList.remove('is-open');
        const toggle = wrapper.querySelector('.custom-dropdown-toggle');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Outside click, Escape and "close the other menus" come from the shared
  // manager in js/components/dropdowns.js. This file is a classic script, so it
  // uses window.MyDropdowns (set once any module imported dropdowns.js) or loads
  // it with a dynamic import.
  let managerPromise = null;
  function withDropdownManager(fn) {
    const ready = typeof window !== 'undefined' && window.MyDropdowns;
    if (ready) {
      fn(ready);
      return;
    }
    if (!managerPromise) {
      managerPromise = import('./dropdowns.js').catch(err => {
        console.error('CustomSelect: cannot load dropdown manager', err);
        return null;
      });
    }
    managerPromise.then(manager => { if (manager) fn(manager); });
  }

  let dropdownCounter = 0;

  /**
   * Initialize a custom dropdown for a given <select class="custom-select">
   * @param {HTMLSelectElement} selectEl
   */
  function initCustomSelect(selectEl) {
    if (!selectEl || selectEl.tagName !== 'SELECT') return null;
    if (selectEl._customSelectController) {
      return selectEl._customSelectController;
    }

    // 1. Create container wrapper
    const wrapper = document.createElement('div');
    wrapper.className = 'custom-select-wrapper';
    if (selectEl.id) {
      wrapper.setAttribute('data-select-id', selectEl.id);
    }

    // Insert wrapper before select, then move select inside wrapper
    selectEl.parentNode.insertBefore(wrapper, selectEl);
    wrapper.appendChild(selectEl);
    selectEl.classList.add('custom-select-hidden');
    // Select gốc chỉ giữ giá trị + sự kiện change; bàn phím và trình đọc màn hình dùng nút thay thế,
    // nên không cho Tab dừng ở nó (trước đây Tab dừng hai lần ở mỗi dropdown).
    const originalTabIndex = selectEl.getAttribute('tabindex');
    selectEl.tabIndex = -1;
    selectEl.setAttribute('aria-hidden', 'true');

    // 2. Create toggle button
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'custom-dropdown-toggle';
    toggle.setAttribute('aria-haspopup', 'listbox');
    toggle.setAttribute('aria-expanded', 'false');
    if (selectEl.id) {
      toggle.id = `${selectEl.id}-trigger`;
      toggle.setAttribute('aria-controls', `${selectEl.id}-menu`);
    }
    if (selectEl.hasAttribute('aria-label')) {
      toggle.setAttribute('aria-label', selectEl.getAttribute('aria-label'));
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = 'custom-dropdown-label';

    const arrowSpan = document.createElement('span');
    arrowSpan.className = 'custom-dropdown-arrow';
    arrowSpan.innerHTML = SVG_CHEVRON;

    toggle.appendChild(labelSpan);
    toggle.appendChild(arrowSpan);
    wrapper.appendChild(toggle);

    // 3. Create dropdown menu
    const menu = document.createElement('div');
    menu.className = 'custom-dropdown-menu';
    menu.setAttribute('role', 'listbox');
    if (selectEl.id) {
      menu.id = `${selectEl.id}-menu`;
      menu.setAttribute('aria-labelledby', `${selectEl.id}-trigger`);
    }

    const list = document.createElement('div');
    list.className = 'custom-dropdown-list';
    menu.appendChild(list);
    wrapper.appendChild(menu);

    // 4. Connect with external <label for="...">
    if (selectEl.id) {
      const associatedLabel = document.querySelector(`label[for="${selectEl.id}"]`);
      if (associatedLabel) {
        associatedLabel.addEventListener('click', (e) => {
          e.preventDefault();
          toggle.focus();
          toggleDropdown();
        });
      }
    }

    // Register with the shared dropdown manager
    const dropdownId = `custom-select-${++dropdownCounter}`;
    let manager = null;
    let unregisterDropdown = null;
    let destroyed = false;
    withDropdownManager(m => {
      if (destroyed) return;
      manager = m;
      unregisterDropdown = m.registerDropdown({
        id: dropdownId,
        root: wrapper,
        isOpen: () => wrapper.classList.contains('is-open'),
        open: openMenu,
        close: (reason) => {
          closeMenu();
          if (reason === 'escape') toggle.focus();
        }
      });
    });

    // Menu rộng theo nội dung: nếu tràn mép phải màn hình thì dịch sang trái (giữ lề 16px).
    const VIEWPORT_GUTTER = 16;
    function placeMenu() {
      menu.style.left = '';
      const wrapperLeft = wrapper.getBoundingClientRect().left;
      const viewportWidth = document.documentElement.clientWidth;
      const overflow = wrapperLeft + menu.offsetWidth - (viewportWidth - VIEWPORT_GUTTER);
      if (overflow > 0) {
        const shift = Math.min(overflow, Math.max(0, wrapperLeft - VIEWPORT_GUTTER));
        menu.style.left = `${-shift}px`;
      }
    }

    // Menu nằm theo nút (position: absolute) nên cuộn trang / đổi cỡ màn hình thì đóng lại,
    // để nó không trôi lên đè header dính đầu trang. Cuộn bên trong menu không tính.
    window.addEventListener('resize', () => {
      if (!wrapper.classList.contains('is-open')) placeMenu();
    }, { passive: true });

    function onViewportChange(e) {
      if (e && e.type === 'scroll' && e.target instanceof Node && menu.contains(e.target)) return;
      closeMenu();
    }

    // Focus một mục mà không cuộn trang (cuộn trang sẽ đóng menu); tự cuộn menu cho mục hiện ra
    function focusItem(item) {
      if (!item) return;
      item.focus({ preventScroll: true });
      if (item.offsetTop < menu.scrollTop) {
        menu.scrollTop = item.offsetTop;
      } else if (item.offsetTop + item.offsetHeight > menu.scrollTop + menu.clientHeight) {
        menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
      }
    }

    function openMenu() {
      wrapper.classList.add('is-open');
      toggle.setAttribute('aria-expanded', 'true');
      placeMenu();

      // Đưa mục đang chọn vào giữa menu bằng cách cuộn chính menu (scrollIntoView có thể cuộn cả trang)
      const activeItem = list.querySelector('.custom-dropdown-item.is-selected');
      if (activeItem) {
        menu.scrollTop = Math.max(0, activeItem.offsetTop - (menu.clientHeight - activeItem.offsetHeight) / 2);
      }

      window.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
      window.addEventListener('resize', onViewportChange, { passive: true });
    }

    function closeMenu() {
      wrapper.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      window.removeEventListener('scroll', onViewportChange, { capture: true });
      window.removeEventListener('resize', onViewportChange);
    }

    // Toggle dropdown state
    function toggleDropdown(forceState) {
      if (selectEl.disabled) return;
      const isOpen = typeof forceState === 'boolean'
        ? forceState
        : !wrapper.classList.contains('is-open');

      if (isOpen) {
        if (manager) {
          manager.openDropdown(dropdownId); // closes every other menu, then openMenu()
        } else {
          closeAllDropdowns(wrapper); // manager not loaded yet: at least close other selects
          openMenu();
        }
      } else {
        closeMenu();
      }
    }

    // Select option by value
    function selectValue(val, dispatchEvents = true) {
      if (selectEl.value !== val) {
        // Set underlying select value
        const originalSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
        if (originalSetter) {
          originalSetter.call(selectEl, val);
        } else {
          selectEl.value = val;
        }

        if (dispatchEvents) {
          selectEl.dispatchEvent(new Event('change', { bubbles: true }));
          selectEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      syncActiveOption();
    }

    // Sync UI with current selectEl state
    function syncActiveOption() {
      const currentVal = selectEl.value;
      const items = list.querySelectorAll('.custom-dropdown-item');
      let selectedText = '';

      items.forEach(item => {
        const isMatch = item.getAttribute('data-value') === currentVal;
        item.classList.toggle('is-selected', isMatch);
        item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        if (isMatch) {
          selectedText = item.querySelector('.custom-dropdown-item-text')?.textContent || '';
        }
      });

      // Fallback if no matching item found
      if (!selectedText) {
        const selectedOpt = selectEl.options[selectEl.selectedIndex];
        selectedText = selectedOpt ? selectedOpt.textContent : (selectEl.options[0]?.textContent || '');
      }

      labelSpan.textContent = selectedText;
      toggle.disabled = selectEl.disabled;
      wrapper.classList.toggle('is-disabled', selectEl.disabled);
      // Menu đóng vẫn chiếm chỗ (visibility: hidden): đặt sẵn vị trí để nó không thò quá mép phải,
      // nếu không trang rộng hơn màn hình và iPhone thu nhỏ cả trang (header, bottom nav lệch cỡ).
      placeMenu();
    }

    // Rebuild options list when <option> children change
    function rebuildOptions() {
      list.innerHTML = '';
      const options = Array.from(selectEl.options);

      options.forEach(opt => {
        const item = document.createElement('div');
        item.className = 'custom-dropdown-item';
        item.setAttribute('role', 'option');
        item.setAttribute('data-value', opt.value);
        item.tabIndex = -1;

        if (opt.disabled) {
          item.classList.add('is-disabled');
          item.setAttribute('aria-disabled', 'true');
        }

        const textSpan = document.createElement('span');
        textSpan.className = 'custom-dropdown-item-text';
        textSpan.textContent = opt.textContent;

        const checkSpan = document.createElement('span');
        checkSpan.className = 'custom-dropdown-item-check';
        checkSpan.innerHTML = SVG_CHECK;

        item.appendChild(textSpan);
        item.appendChild(checkSpan);

        item.addEventListener('click', (e) => {
          e.stopPropagation();
          if (opt.disabled) return;
          selectValue(opt.value, true);
          toggleDropdown(false);
          toggle.focus();
        });

        list.appendChild(item);
      });

      syncActiveOption();
    }

    // Intercept property setter for selectEl.value so programmatic changes sync UI immediately
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    if (descriptor && descriptor.set) {
      Object.defineProperty(selectEl, 'value', {
        get() {
          return descriptor.get.call(this);
        },
        set(v) {
          descriptor.set.call(this, v);
          syncActiveOption();
        },
        configurable: true
      });
    }

    // Observe changes to <select> children & disabled attribute
    const observer = new MutationObserver(() => {
      rebuildOptions();
    });
    observer.observe(selectEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled']
    });

    // Native event listeners
    selectEl.addEventListener('change', () => syncActiveOption());
    selectEl.addEventListener('updateCustomSelect', () => syncActiveOption());

    // Toggle button click
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDropdown();
    });

    // Keyboard navigation
    toggle.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', ' ', 'Enter'].includes(e.key)) {
        e.preventDefault();
        if (!wrapper.classList.contains('is-open')) {
          toggleDropdown(true);
        }
        const activeOrFirst = list.querySelector('.custom-dropdown-item.is-selected') ||
                              list.querySelector('.custom-dropdown-item:not(.is-disabled)');
        focusItem(activeOrFirst);
      }
    });

    menu.addEventListener('keydown', (e) => {
      const items = Array.from(list.querySelectorAll('.custom-dropdown-item:not(.is-disabled)'));
      const currentIndex = items.indexOf(document.activeElement);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = (currentIndex + 1) % items.length;
        focusItem(items[nextIndex]);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = (currentIndex - 1 + items.length) % items.length;
        focusItem(items[prevIndex]);
      } else if (['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        if (document.activeElement && document.activeElement.classList.contains('custom-dropdown-item')) {
          document.activeElement.click();
        }
      } else if (e.key === 'Tab') {
        toggleDropdown(false);
      }
    });

    // Initial build
    rebuildOptions();

    const controller = {
      element: selectEl,
      wrapper,
      toggle,
      menu,
      rebuild: rebuildOptions,
      sync: syncActiveOption,
      destroy() {
        observer.disconnect();
        closeMenu();
        destroyed = true;
        if (unregisterDropdown) unregisterDropdown();
        wrapper.parentNode.insertBefore(selectEl, wrapper);
        wrapper.remove();
        selectEl.classList.remove('custom-select-hidden');
        if (originalTabIndex === null) selectEl.removeAttribute('tabindex');
        else selectEl.setAttribute('tabindex', originalTabIndex);
        selectEl.removeAttribute('aria-hidden');
        delete selectEl._customSelectController;
      }
    };

    selectEl._customSelectController = controller;
    return controller;
  }

  /**
   * Scan and initialize all <select class="custom-select"> elements in DOM
   */
  function initAllCustomSelects(rootContainer = document) {
    const selects = rootContainer.querySelectorAll('select.custom-select');
    selects.forEach(select => initCustomSelect(select));
  }

  // Auto initialize on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initAllCustomSelects());
  } else {
    initAllCustomSelects();
  }

  return {
    init: initCustomSelect,
    initAll: initAllCustomSelects,
    closeAll: closeAllDropdowns
  };
});
