// ==========================================================================
// MYENGLISHLIB - AUTH MANAGER
// Quản lý trạng thái đăng nhập Google trên toàn bộ app
// Khi login: load tiến trình từ Firestore và merge tiến độ khách vào tài khoản
// Khi logout: trả về tiến độ ban đầu ("chưa có gì") và dọn dẹp bộ nhớ
// ==========================================================================

import {
  auth,
  googleProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from './firebase.js';

import {
  storage,
  setCurrentUser,
  clearGuestProgressFlag,
  ACTIVE_UID_KEY
} from './storage.js';

import { startSync, flushSync, stopSync } from './sync.js';

// Tự động kích hoạt bộ đếm thời gian học tập thông minh
import { studyTimer } from './study-timer.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { showNotificationModal, showToast } from '../components/notification-modal.js';
import { registerDropdown, openDropdown } from '../components/dropdowns.js';

const AUTH_USER_DROPDOWN_ID = 'auth-user-widget';

export const AUTH_CACHE_KEY = 'myenglishlib_user_cache';

export function getCachedUser() {
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function setCachedUser(user) {
  try {
    if (user) {
      localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify({
        displayName: user.displayName,
        photoURL: user.photoURL,
        email: user.email,
        uid: user.uid
      }));
      document.documentElement.classList.add('has-cached-user');
    } else {
      localStorage.removeItem(AUTH_CACHE_KEY);
      document.documentElement.classList.remove('has-cached-user');
    }
  } catch (e) {}
}

// ---- Singleton Auth Manager ----
class AuthManager {
  constructor() {
    if (typeof window !== 'undefined' && window.__authManagerInstance) {
      return window.__authManagerInstance;
    }
    if (typeof window !== 'undefined') {
      window.__authManagerInstance = this;
    }

    this._user = null;
    this._listeners = [];
    this._isLoggingIn = false;
    this._isLoggingOut = false;

    // Lắng nghe thay đổi trạng thái đăng nhập từ Firebase
    onAuthStateChanged(auth, async (user) => {
      // Nếu đang trong tiến trình logOut thủ công, để logOut() tự xử lý dọn dẹp
      if (this._isLoggingOut) return;

      this._user = user;
      setCachedUser(user);

      if (user) {
        setCurrentUser(user.uid);
        await this._syncOnLogin(user);
      } else {
        const activeUid = localStorage.getItem(ACTIVE_UID_KEY);
        if (activeUid) {
          // Người dùng vừa bị logout ngoài ý muốn (hết session hoặc từ tab khác)
          this._handleLogoutCleanup();
          return;
        } else {
          setCurrentUser(null);
        }
      }

      this._notifyListeners(user);
      this._updateNavbarUI(user);

      // Thông báo toàn bộ app cập nhật UI ngay lập tức không cần F5
      eventBus.emit(EVENTS.AUTH_STATE_CHANGED, {
        user, isSynced: true
      });
    });
  }

  /** Load từ Firestore và đồng bộ tiến độ khi login */
  // Toàn bộ quyết định merge / ghi cloud nằm trong Sync module (js/core/sync/engine.js)
  async _syncOnLogin(user) {
    try {
      const result = await startSync(user);
      if (result.status === 'synced' || result.status === 'error') {
        // 'error' = đã gộp & áp dữ liệu xuống máy nhưng lần ghi đầu lỗi; engine tự thử lại
        clearGuestProgressFlag();
        // Dữ liệu cloud có thể mang lastDate cũ -> tính lại streak cho hôm nay
        storage.checkStreak();
        console.log(result.status === 'synced'
          ? '[Auth] Đồng bộ dữ liệu tài khoản thành công ✓'
          : '[Auth] Đã tải dữ liệu tài khoản, đang thử ghi lại lên cloud…');
      } else if (result.status === 'offline') {
        console.warn('[Auth] Chưa đọc được dữ liệu cloud — giữ tiến độ trên máy, sẽ thử lại khi có mạng.');
      }
    } catch (err) {
      console.warn('[Auth] Lỗi đồng bộ khi đăng nhập:', err.message);
    }
  }

  _notifyListeners(user) {
    this._listeners.forEach(cb => {
      try { cb(user); } catch (e) { console.error(e); }
    });
  }

  /** Lấy user hiện tại synchronously (null nếu chưa login) */
  get currentUser() {
    return this._user ?? null;
  }

  /** Kiểm tra đã đăng nhập chưa */
  get isLoggedIn() {
    return !!this._user;
  }

  /** Đăng nhập bằng Google Popup */
  async signInWithGoogle() {
    if (this._isLoggingIn) return null;
    this._isLoggingIn = true;
    this._setLoginButtonsLoading(true);

    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user') {
        console.log('User đã đóng popup đăng nhập');
      } else if (err.code === 'auth/popup-blocked') {
        showNotificationModal({
          title: 'Cửa sổ đăng nhập bị chặn',
          message: 'Trình duyệt của bạn đã chặn cửa sổ bật lên (Pop-up) của Google. Vui lòng nhấn vào biểu tượng chặn pop-up trên thanh địa chỉ trình duyệt để cho phép và thử lại nhé!',
          type: 'warning',
          confirmText: 'Đã hiểu'
        });
      } else if (err.code === 'auth/network-request-failed') {
        showNotificationModal({
          title: 'Lỗi kết nối mạng',
          message: 'Không thể kết nối đến máy chủ xác thực của Google. Vui lòng kiểm tra lại đường truyền Internet của bạn và thử lại.',
          type: 'error',
          confirmText: 'Đã hiểu'
        });
      } else if (err.code === 'auth/cancelled-popup-request') {
        console.log('Thao tác đăng nhập trước đó đã bị hủy');
      } else {
        console.error('Lỗi đăng nhập Google:', err);
        showNotificationModal({
          title: 'Đăng nhập không thành công',
          message: 'Đã có sự cố xảy ra trong quá trình đăng nhập Google. Vui lòng thử lại sau giây lát.',
          type: 'error',
          confirmText: 'Đóng'
        });
      }
      return null;
    } finally {
      this._isLoggingIn = false;
      this._setLoginButtonsLoading(false);
    }
  }

  _setLoginButtonsLoading(isLoading) {
    const loginBtn = document.getElementById('auth-login-btn');
    if (loginBtn) {
      loginBtn.disabled = isLoading;
      if (isLoading) {
        loginBtn.classList.add('is-loading');
      } else {
        loginBtn.classList.remove('is-loading');
      }
    }
  }

  /** Đăng xuất: Trả tiến độ về ban đầu ("chưa có gì") & dọn dẹp sạch sẽ */
  async logOut() {
    if (this._isLoggingOut) return;
    this._isLoggingOut = true;

    try {
      const currentUser = this._user || auth.currentUser;
      if (currentUser) {
        // 1. Flush ngay mọi dữ liệu đang chờ lên cloud trước khi thoát (tối đa 4s, không treo khi offline)
        await flushSync({ timeoutMs: 4000 });
      }

      // 2. Đăng xuất Firebase
      await signOut(auth);

      // 3. Reset toàn bộ tiến độ local về ban đầu ("chưa có gì")
      this._handleLogoutCleanup();
    } catch (err) {
      console.error('Lỗi khi đăng xuất:', err);
      showToast({ message: 'Đã có lỗi khi đăng xuất, tài khoản đã được dọn sạch trên máy.', type: 'warning' });
      this._handleLogoutCleanup();
    } finally {
      this._isLoggingOut = false;
    }
  }

  _handleLogoutCleanup() {
    this._user = null;
    setCachedUser(null);
    stopSync();
    setCurrentUser(null);

    // Reset toàn bộ tiến độ local về ban đầu ("chưa có gì")
    storage.resetToDefault();
    studyTimer.reset();

    // Cập nhật giao diện navbar ngay lập tức
    this._updateNavbarUI(null);

    // Thông báo toàn bộ app cập nhật UI ngay lập tức không cần F5
    this._notifyListeners(null);
    eventBus.emit(EVENTS.AUTH_STATE_CHANGED, {
      user: null, isSynced: true
    });
    console.log('[Auth] Đã đăng xuất & trả tiến độ về trạng thái ban đầu ✓');
  }

  /** Lấy user hiện tại */
  getUser() {
    return this._user;
  }

  /** Đăng ký callback khi auth state thay đổi */
  onChange(callback) {
    this._listeners.push(callback);
    if (this._user !== undefined) callback(this._user);
  }

  // ---- UI Update ----
  _updateNavbarUI(user) {
    const loginBtn = document.getElementById('auth-login-btn');
    const userWidget = document.getElementById('auth-user-widget');
    const userAvatar = document.getElementById('auth-user-avatar');
    const userName = document.getElementById('auth-user-name');
    const logoutBtn = document.getElementById('auth-logout-btn');
    const skeleton = document.querySelector('.auth-loading-skeleton');
    // Ẩn skeleton khi auth đã resolve
    if (skeleton) skeleton.style.display = 'none';

    if (user) {
      // Đã đăng nhập → hiện widget avatar + tên, ẩn nút đăng nhập
      if (loginBtn) loginBtn.style.display = 'none';
      if (userWidget) userWidget.style.display = 'flex';

      if (userAvatar) {
        const DEFAULT_AVATAR = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='32' fill='%23a0aab4'/%3E%3Ccircle cx='32' cy='24' r='11' fill='%23dde3e9'/%3E%3Cellipse cx='32' cy='56' rx='20' ry='16' fill='%23dde3e9'/%3E%3C/svg%3E`;
        userAvatar.src = user.photoURL || DEFAULT_AVATAR;
        userAvatar.alt = user.displayName || 'User';
      }
      if (userName) {
        const firstName = (user.displayName || 'User').split(' ')[0];
        userName.textContent = firstName;
      }

      const dropdownName = document.getElementById('auth-dropdown-name');
      const dropdownEmail = document.getElementById('auth-dropdown-email');
      if (dropdownName) dropdownName.textContent = user.displayName || 'User';
      if (dropdownEmail) dropdownEmail.textContent = user.email || '';

      const rankLink = document.getElementById('authDropdownRankLink');
      if (rankLink) {
        const isRankPage = window.location.pathname.endsWith('leaderboard.html') || window.location.pathname.endsWith('leaderboard');
        if (isRankPage) {
          rankLink.classList.add('active');
        } else {
          rankLink.classList.remove('active');
        }
      }

      if (logoutBtn) logoutBtn.style.display = 'flex';
    } else {
      // Chưa đăng nhập → hiện nút đăng nhập, ẩn widget avatar
      if (loginBtn) loginBtn.style.display = 'inline-flex';
      if (userWidget) {
        userWidget.style.display = 'none';
        userWidget.classList.remove('is-open');
      }
    }
  }
}

export const authManager = (typeof window !== 'undefined' && window.__authManagerInstance)
  ? window.__authManagerInstance
  : new AuthManager();

if (typeof window !== 'undefined') {
  window.authManager = authManager;
}

// ---- Auto-bind navbar buttons after DOM ready (idempotent) ----
function bindAuthButtons() {
  const loginBtn = document.getElementById('auth-login-btn');
  const logoutBtn = document.getElementById('auth-logout-btn');
  const userWidget = document.getElementById('auth-user-widget');
  const rankLink = document.getElementById('authDropdownRankLink');

  // Khởi tạo trạng thái ban đầu:
  const activeOrCachedUser = authManager.currentUser || getCachedUser();
  if (activeOrCachedUser) {
    authManager._updateNavbarUI(activeOrCachedUser);
  } else {
    if (userWidget) userWidget.style.display = 'none';
    if (loginBtn) loginBtn.style.display = 'inline-flex';
  }

  if (rankLink && !rankLink._hasAuthBound) {
    rankLink._hasAuthBound = true;
    rankLink.addEventListener('click', () => {
      if (userWidget) userWidget.classList.remove('is-open');
    });
  }

  if (loginBtn && !loginBtn._hasAuthBound) {
    loginBtn._hasAuthBound = true;
    loginBtn.addEventListener('click', (e) => {
      e.preventDefault();
      authManager.signInWithGoogle();
    });
  }

  if (logoutBtn && !logoutBtn._hasAuthBound) {
    logoutBtn._hasAuthBound = true;
    logoutBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (userWidget) userWidget.classList.remove('is-open');
      await authManager.logOut();
    });
  }

  // Toggle user dropdown (chỉ hoạt động khi đã đăng nhập)
  const userWidgetBtn = document.getElementById('auth-user-widget-btn');
  // Chỉ 1 dropdown mở tại 1 thời điểm; click ngoài / Escape do dropdowns.js xử lý
  if (userWidgetBtn && userWidget && !userWidgetBtn._hasAuthBound) {
    userWidgetBtn._hasAuthBound = true;
    registerDropdown({
      id: AUTH_USER_DROPDOWN_ID,
      root: userWidget,
      isOpen: () => userWidget.classList.contains('is-open'),
      open: () => userWidget.classList.add('is-open'),
      close: () => userWidget.classList.remove('is-open')
    });
    userWidgetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (userWidget.classList.contains('is-open')) {
        userWidget.classList.remove('is-open');
      } else {
        openDropdown(AUTH_USER_DROPDOWN_ID);
      }
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindAuthButtons);
} else {
  bindAuthButtons();
}
