// ==========================================================================
// MYENGLISHLIB - CÔNG TẮC "CHUYỂN ĐỘNG MƯỢT" (pure)
// Một công tắc trong menu tài khoản, lưu trên máy (không đồng bộ tài khoản).
// Mặc định BẬT. Tắt thì: <html class="motion-off"> (CSS tắt nảy, chuyển câu),
// không bắn Hạt, không pháo giấy, điểm hiện ngay.
// Script đầu trang (partials/head.html) đọc cùng khoá để đặt class trước khi vẽ.
// Không đụng window/DOM: store (getItem/setItem) truyền vào để test thay được.
// ==========================================================================

export const MOTION_PREF_KEY = 'myenglishlib_motion';
export const MOTION_OFF_CLASS = 'motion-off';

/** Giá trị đã lưu → bật? Chỉ 'off' là tắt; trống / hỏng → bật (mặc định). */
export function parseMotionPref(raw) {
  return raw !== 'off';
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
export function createMotionPref(store) {
  const getStore = () => (store === undefined ? browserStore() : store);
  const listeners = new Set();
  const api = {
    isOn() {
      try { return parseMotionPref(getStore()?.getItem(MOTION_PREF_KEY) ?? null); } catch (e) { return true; }
    },
    set(on) {
      try { getStore()?.setItem(MOTION_PREF_KEY, on ? 'on' : 'off'); } catch (e) {}
      listeners.forEach(fn => { try { fn(!!on); } catch (e) {} });
      return !!on;
    },
    /** fn(on) mỗi khi đổi trong tab này; trả về hàm huỷ */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
  return api;
}

/** Bản dùng chung của trang (localStorage) */
export const motionPref = createMotionPref();
