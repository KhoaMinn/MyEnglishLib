// ==========================================================================
// MYENGLISHLIB - DROPDOWN MANAGER
// One registry for every popup menu (nav dropdowns, theme picker, user widget,
// custom selects): opening one closes the others, and a single document
// listener handles outside click + Escape.
//
// ES module. Classic scripts (navbar.js, custom-select.js) use the same
// instance through window.MyDropdowns or a dynamic import('./dropdowns.js').
// State lives on globalThis so the module stays a singleton even if it is
// evaluated twice under different URLs.
//
// close(reason) receives: 'other' (another dropdown opened), 'outside'
// (click outside), 'escape' (Escape key) or 'api' (closeDropdown /
// closeAllDropdowns called directly).
// ==========================================================================

const STATE_KEY = '__myEnglishLibDropdowns';

function createManager() {
  const entries = new Map();
  let listenersAttached = false;

  function closeEntry(entry, reason) {
    if (entry.isOpen()) entry.close(reason);
  }

  function closeAllDropdowns(exceptId, reason = 'api') {
    // Copy first: a close() callback may unregister.
    [...entries.values()].forEach(entry => {
      if (entry.id !== exceptId) closeEntry(entry, reason);
    });
  }

  function onDocumentClick(e) {
    [...entries.values()].forEach(entry => {
      if (entry.isOpen() && !entry.contains(e.target)) entry.close('outside');
    });
  }

  function onDocumentKeydown(e) {
    if (e.key === 'Escape') closeAllDropdowns(undefined, 'escape');
  }

  function ensureListeners() {
    if (listenersAttached || typeof document === 'undefined') return;
    listenersAttached = true;
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onDocumentKeydown);
  }

  /**
   * @param {{ id: string, isOpen: () => boolean, close: (reason: string) => void,
   *           open?: () => void, root?: Element, contains?: (target: any) => boolean }} options
   *   `contains` (or `root`, used as root.contains(target)) decides what counts as
   *   "inside" for outside-click. Without either, outside-click never closes it.
   * @returns {() => void} unregister
   */
  function registerDropdown({ id, isOpen, close, open, root, contains }) {
    if (!id || typeof isOpen !== 'function' || typeof close !== 'function') {
      throw new TypeError('registerDropdown needs { id, isOpen, close }');
    }
    const entry = {
      id,
      isOpen,
      close,
      open,
      contains: contains || (root ? target => root.contains(target) : () => true)
    };
    entries.set(id, entry);
    ensureListeners();
    return () => {
      if (entries.get(id) === entry) entries.delete(id);
    };
  }

  /** Close every other registered dropdown, then call the entry's open(). */
  function openDropdown(id) {
    closeAllDropdowns(id, 'other');
    const entry = entries.get(id);
    if (entry && typeof entry.open === 'function') entry.open();
  }

  function closeDropdown(id, reason = 'api') {
    const entry = entries.get(id);
    if (entry) closeEntry(entry, reason);
  }

  return { registerDropdown, openDropdown, closeDropdown, closeAllDropdowns };
}

const manager = globalThis[STATE_KEY] || (globalThis[STATE_KEY] = createManager());

export const { registerDropdown, openDropdown, closeDropdown, closeAllDropdowns } = manager;

if (typeof window !== 'undefined') {
  window.MyDropdowns = manager;
}
