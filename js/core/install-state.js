// ==========================================================================
// MYENGLISHLIB - CÀI ỨNG DỤNG (pure)
// Quyết định mục "Cài Ứng Dụng" trong menu tài khoản làm gì, từ vài sự thật về trình duyệt.
// Không đụng window/DOM: trang đọc môi trường bằng readInstallEnv() rồi truyền vào.
// ==========================================================================

/**
 * @typedef {Object} InstallEnv
 * @property {boolean} standalone  đang chạy như app đã cài (display-mode: standalone)
 * @property {boolean} hasPrompt   trình duyệt đã đưa sự kiện beforeinstallprompt (Chrome/Edge/Android)
 * @property {boolean} isIos       iPhone/iPad (mọi trình duyệt trên iOS đều là Safari bên dưới)
 */

/**
 * 'installed'    — đang mở app đã cài: ẩn mục cài
 * 'prompt'       — bấm là hiện hộp cài của trình duyệt
 * 'ios-guide'    — iOS: hướng dẫn Chia sẻ → Thêm vào Màn hình chính
 * 'manual-guide' — trình duyệt khác (Firefox, Safari macOS, hoặc đã cài rồi nhưng mở trong tab)
 * @param {InstallEnv} env
 */
export function installMode({ standalone, hasPrompt, isIos }) {
  if (standalone) return 'installed';
  if (hasPrompt) return 'prompt';
  if (isIos) return 'ios-guide';
  return 'manual-guide';
}

/** userAgent/platform/maxTouchPoints → có phải iPhone/iPad không (iPadOS báo là "MacIntel" có cảm ứng) */
export function isIosDevice({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  return platform === 'MacIntel' && maxTouchPoints > 1;
}
