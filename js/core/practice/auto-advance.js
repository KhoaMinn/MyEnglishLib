// ==========================================================================
// MYENGLISHLIB - TỰ CHUYỂN CÂU (pure)
// Trả lời ĐÚNG thì sau một nhịp ngắn tự sang câu kế (GLOSSARY "Tự Chuyển Câu").
// Công tắc dùng chung cho Trắc Nghiệm, Điền Từ, Ghép Câu, Sổ từ sai; mặc định BẬT,
// lưu trên máy. Thời gian chờ theo dạng bài ở autoAdvanceDelay().
// Không đụng window/DOM: store (getItem/setItem) truyền vào để test thay được.
// ==========================================================================

export const AUTO_ADVANCE_KEY = 'myenglishlib_auto_advance';

/** Chờ bao lâu (ms) trước khi tự sang câu, theo dạng bài. */
export const AUTO_ADVANCE_MS = Object.freeze({
  quiz: 1000,          // thấy ô xanh + Hạt là đủ
  mistakes: 1000,
  'fill-blank': 1800,  // kịp liếc câu dịch vừa hiện
  scramble: 1800       // khi tắt Giọng Đọc; bật thì chờ đọc xong câu (xem dưới)
});

/** Ghép Câu khi bật Giọng Đọc: chờ đọc xong câu tiếng Anh, ước theo số từ, trong khoảng này. */
export const SCRAMBLE_SPEECH_MS = Object.freeze({ base: 900, perWord: 330, min: 1800, max: 4000 });

/** Giá trị đã lưu → bật? Chỉ 'off' là tắt; trống / hỏng → bật. */
export function parseAutoAdvance(raw) {
  return raw !== 'off';
}

/**
 * @param {string} kind 'quiz' | 'mistakes' | 'fill-blank' | 'scramble'
 * @param {{ voiceOn?: boolean, sentence?: string }} [opts] Ghép Câu: câu được tự đọc khi đúng
 */
export function autoAdvanceDelay(kind, { voiceOn = true, sentence = '' } = {}) {
  if (kind === 'scramble' && voiceOn) {
    const words = String(sentence).trim().split(/\s+/).filter(Boolean).length;
    const { base, perWord, min, max } = SCRAMBLE_SPEECH_MS;
    return Math.min(max, Math.max(min, base + words * perWord));
  }
  return AUTO_ADVANCE_MS[kind] ?? AUTO_ADVANCE_MS.quiz;
}

function browserStore() {
  try {
    return globalThis.localStorage || null;
  } catch (e) {
    return null;
  }
}

/** @param {{ getItem(k:string): string|null, setItem(k:string, v:string): void } | null} [store] */
export function createAutoAdvancePref(store) {
  const getStore = () => (store === undefined ? browserStore() : store);
  const listeners = new Set();
  const api = {
    isOn() {
      try { return parseAutoAdvance(getStore()?.getItem(AUTO_ADVANCE_KEY) ?? null); } catch (e) { return true; }
    },
    set(on) {
      try { getStore()?.setItem(AUTO_ADVANCE_KEY, on ? 'on' : 'off'); } catch (e) {}
      listeners.forEach(fn => { try { fn(!!on); } catch (e) {} });
      return !!on;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
  return api;
}

export const autoAdvancePref = createAutoAdvancePref();
