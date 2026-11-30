// ==========================================================================
// MYENGLISHLIB - THÔNG BÁO + CÀI ỨNG DỤNG TRONG MENU TÀI KHOẢN
// Hai dòng (cả khi chưa đăng nhập):
//   Thông Báo    — công tắc cuối của mục "Cài Đặt" (nối tiếp sound-settings.js);
//                  chỉ xin quyền khi người dùng bấm.
//   Cài Ứng Dụng — sau đường kẻ, cạnh Đăng Xuất/Đăng Nhập: hộp cài của trình duyệt
//                  (Chrome/Edge/Android) hoặc modal hướng dẫn (iOS, Firefox…);
//                  ẩn khi đang mở app đã cài.
// Nạp ở cuối partials/header.html; điền vào chỗ trống <div class="auth-app-section">.
// Luật thuần: js/core/install-state.js, js/core/notify-prefs.js. Gửi: system-notify.js.
// ==========================================================================

import { installMode, isIosDevice } from '../core/install-state.js';
import { notifyPrefs, notifyState, NOTIFY_PREFS_KEY } from '../core/notify-prefs.js';
import {
  registerServiceWorker, notificationsSupported, notificationPermission, showSystemNotification
} from './system-notify.js';
import { showNotificationModal, showToast } from './notification-modal.js';
import { ICONS } from '../utils/icons.js';

let deferredPrompt = null;   // sự kiện beforeinstallprompt giữ lại để gọi prompt() khi bấm

const isIos = () => isIosDevice({
  userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints || 0
});
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

function currentInstallMode() {
  return installMode({ standalone: isStandalone(), hasPrompt: !!deferredPrompt, isIos: isIos() });
}

function currentNotifyState() {
  return notifyState({
    supported: notificationsSupported(),
    permission: notificationPermission(),
    enabled: notifyPrefs.isEnabled(),
    isIos: isIos(),
    standalone: isStandalone()
  });
}

const NOTIFY_LABEL = { blocked: 'Thông Báo Bị Chặn' };

function sectionHtml() {
  return `
      <button type="button" class="toggle-row" role="switch" data-app-notify aria-checked="false">
        <span class="toggle-row-icon">${ICONS.bell(16)}</span>
        <span class="toggle-row-label">Thông Báo</span>
        <span class="toggle-switch" aria-hidden="true"></span>
      </button>
      <div class="auth-menu-divider" role="separator"></div>
      <button type="button" class="toggle-row" data-app-install>
        <span class="toggle-row-icon">${ICONS.download(16)}</span>
        <span class="toggle-row-label">Cài Ứng Dụng</span>
      </button>`;
}

function syncRows() {
  const installed = currentInstallMode() === 'installed';
  document.querySelectorAll('[data-app-install]').forEach(btn => { btn.hidden = installed; });
  const state = currentNotifyState();
  document.querySelectorAll('[data-app-notify]').forEach(btn => {
    btn.setAttribute('aria-checked', state === 'on' ? 'true' : 'false');
    btn.querySelector('.toggle-row-label').textContent = NOTIFY_LABEL[state] || 'Thông Báo';
  });
}

// ---------------------------------------------------------------- cài ứng dụng
async function onInstallClick() {
  const mode = currentInstallMode();
  if (mode === 'prompt') {
    const prompt = deferredPrompt;
    deferredPrompt = null;            // mỗi sự kiện chỉ prompt() được một lần
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch (e) {
      console.error('[Install] Không mở được hộp cài:', e);
    }
    syncRows();
    return;
  }
  if (mode === 'ios-guide') {
    showNotificationModal({
      title: 'Cài Lên iPhone/iPad',
      message: 'Mở trang này bằng Safari, bấm nút Chia sẻ (hình vuông có mũi tên lên) rồi chọn "Thêm vào Màn hình chính". Sau đó mở MyEnglishLib từ màn hình chính.',
      type: 'info'
    });
    return;
  }
  showNotificationModal({
    title: 'Cài Ứng Dụng',
    message: 'Trình duyệt này chưa cho cài trực tiếp. Hãy mở trang bằng Chrome hoặc Edge rồi chọn "Cài đặt MyEnglishLib" trong menu (trên Android: "Thêm vào màn hình chính"). Nếu đã cài rồi, mở app từ màn hình chính hoặc danh sách ứng dụng.',
    type: 'info'
  });
}

// ---------------------------------------------------------------- thông báo
async function onNotifyClick() {
  const state = currentNotifyState();
  if (state === 'on') {
    notifyPrefs.setEnabled(false);
    showToast({ message: 'Tắt rồi nè. Khi nào nhớ từ vựng thì bật lại nha!', type: 'info' });
    return;
  }
  if (state === 'ios-needs-install') {
    showNotificationModal({
      title: 'Cài Ứng Dụng Trước',
      message: 'Trên iPhone/iPad, thông báo chỉ chạy khi đã cài ứng dụng: bấm Chia sẻ → "Thêm vào Màn hình chính", mở app từ màn hình chính rồi bật Thông Báo trong menu tài khoản.',
      type: 'info'
    });
    return;
  }
  if (state === 'unsupported') {
    showNotificationModal({ title: 'Không Hỗ Trợ', message: 'Trình duyệt này không hỗ trợ thông báo.', type: 'warning' });
    return;
  }
  if (state === 'blocked') {
    showNotificationModal({
      title: 'Thông Báo Đang Bị Chặn',
      message: 'Bạn đã chặn thông báo cho trang này. Bấm biểu tượng ổ khoá (hoặc cài đặt trang) cạnh thanh địa chỉ → Thông báo → Cho phép, rồi tải lại trang.',
      type: 'warning'
    });
    return;
  }

  // 'off': xin quyền nếu chưa có (chỉ ở đây, khi người dùng bấm)
  let permission = notificationPermission();
  if (permission !== 'granted') {
    try {
      permission = await Notification.requestPermission();
    } catch (e) {
      permission = 'default';
    }
  }
  if (permission !== 'granted') {
    syncRows();
    if (permission === 'denied') showToast({ message: 'Bạn đã chặn thông báo.', type: 'warning' });
    return;
  }
  notifyPrefs.setEnabled(true);
  const shown = await showSystemNotification({
    title: 'Bật rồi nha!',
    body: 'Từ giờ app sẽ rủ bạn khi có người vào phòng Mưa Từ, và nhắc nhẹ khi từ vựng nhớ bạn quá.',
    tag: 'notify-enabled'
  });
  if (!shown) showToast({ message: 'Đã bật thông báo.', type: 'success' });
}

// ---------------------------------------------------------------- khởi tạo
function setupAppSettings() {
  document.querySelectorAll('.auth-app-section').forEach(section => {
    if (!section.querySelector('[data-app-notify]')) section.innerHTML = sectionHtml();
  });
  syncRows();

  document.addEventListener('click', (e) => {
    const install = e.target.closest?.('[data-app-install]');
    const notify = e.target.closest?.('[data-app-notify]');
    if (!install && !notify) return;
    e.stopPropagation();
    if (install) onInstallClick();
    else onNotifyClick();
  });

  notifyPrefs.subscribe(syncRows);
  window.addEventListener('storage', (e) => {
    if (e.key === NOTIFY_PREFS_KEY || e.key === null) syncRows();
  });
  // quyền có thể đổi trong cài đặt trình duyệt khi trang đang mở
  navigator.permissions?.query({ name: 'notifications' })
    .then(status => { status.onchange = syncRows; })
    .catch(() => {});
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();                 // không để trình duyệt tự chèn banner mời cài
  deferredPrompt = e;
  syncRows();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  syncRows();
  showToast({ message: 'Cài xong rồi nè! Thỉnh thoảng nhớ ghé thăm từ vựng nha.', type: 'success', duration: 5000 });
});

registerServiceWorker();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupAppSettings);
} else {
  setupAppSettings();
}
