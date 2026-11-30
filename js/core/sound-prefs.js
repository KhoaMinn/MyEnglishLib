// ==========================================================================
// MYENGLISHLIB - CÀI ĐẶT ÂM THANH (pure)
// Hai công tắc trong menu tài khoản, lưu trên máy (không đồng bộ tài khoản):
//   effects — âm hiệu ứng (js/shared/sfx.js tự im khi tắt)
//   voice   — giọng đọc TỰ ĐỘNG (audioPlayer.speakAuto); bấm nút loa thì vẫn đọc
// Đọc lại store mỗi lần hỏi nên đổi ở tab khác cũng có tác dụng ngay.
// Không đụng window/DOM: store (getItem/setItem) truyền vào để test thay được.
// ==========================================================================

export const SOUND_PREFS_KEY = 'myenglishlib_sound_prefs';
/** Nút loa cũ của Mưa Từ ('on' | 'off') — chỉ đọc để chuyển sang khoá mới */
export const LEGACY_WORDRAIN_SOUND_KEY = 'myenglishlib_wordrain_sound';
export const SOUND_PREF_NAMES = Object.freeze(['effects', 'voice']);
export const DEFAULT_SOUND_PREFS = Object.freeze({ effects: true, voice: true });

/** Chuỗi đã lưu (+ khoá cũ của Mưa Từ) → { effects, voice }. Dữ liệu hỏng → mặc định. */
export function parseSoundPrefs(raw, legacyRaw = null) {
  const prefs = { ...DEFAULT_SOUND_PREFS };
  let saved = null;
  if (raw) {
    try { saved = JSON.parse(raw); } catch (e) { saved = null; }
  }
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    SOUND_PREF_NAMES.forEach(name => {
      if (typeof saved[name] === 'boolean') prefs[name] = saved[name];
    });
  } else if (legacyRaw === 'off') {
    prefs.effects = false;
  }
  return prefs;
}

function browserStore() {
  try {
    return globalThis.localStorage || null;
  } catch (e) {
    return null;                    // chế độ riêng tư / bị chặn bộ nhớ
  }
}

/**
 * @param {{ getItem(k:string): string|null, setItem(k:string, v:string): void } | null} [store]
 */
export function createSoundPrefs(store) {
  const getStore = () => (store === undefined ? browserStore() : store);
  const read = (key) => {
    try { return getStore()?.getItem(key) ?? null; } catch (e) { return null; }
  };
  const listeners = new Set();

  const api = {
    get() {
      return parseSoundPrefs(read(SOUND_PREFS_KEY), read(LEGACY_WORDRAIN_SOUND_KEY));
    },
    isOn(name) {
      return api.get()[name] !== false;
    },
    set(name, on) {
      if (!SOUND_PREF_NAMES.includes(name)) throw new Error(`Không có công tắc âm thanh "${name}"`);
      const next = { ...api.get(), [name]: !!on };
      try { getStore()?.setItem(SOUND_PREFS_KEY, JSON.stringify(next)); } catch (e) {}
      listeners.forEach(fn => { try { fn(next); } catch (e) {} });
      return next;
    },
    /** fn(prefs) mỗi khi đổi trong tab này; trả về hàm huỷ */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
  return api;
}

/** Bản dùng chung của trang (localStorage) */
export const soundPrefs = createSoundPrefs();
