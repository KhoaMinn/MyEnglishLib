// ==========================================================================
// MYENGLISHLIB - REALTIME LEADERBOARD (REAL USERS ONLY)
// Bảng Vàng Đua Top người dùng thật từ Firestore
// Hoàn toàn không hardcode dữ liệu mẫu
// ==========================================================================

import { db, auth } from '../core/firebase.js';
import {
  collection,
  doc,
  setDoc,
  getDocs,
  query,
  limit
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { storage } from '../core/storage.js';
import { authManager } from '../core/auth.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { formatStudyTime } from '../utils/format.js';
import { ICONS } from '../utils/icons.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { showToast } from '../components/notification-modal.js';



class LeaderboardController {
  constructor() {
    this.container = document.getElementById('leaderboardSection');
    this.usersList = [];
    this.isCloudLoaded = false;

    this.init();
  }

  async init() {
    if (!this.container) return;

    this.bindEvents();
    if (!this.container.querySelector('.leaderboard-skeleton-wrapper')) {
      this.renderSkeleton();
    }
    await this.fetchLeaderboardData();
    this.render();

    // Lắng nghe khi có bài kiểm tra hoàn thành hoặc auth thay đổi
    eventBus.on(EVENTS.TEST_COMPLETED, () => {
      this.refreshUserInList();
      this.render();
    });

    eventBus.on(EVENTS.AUTH_STATE_CHANGED, async () => {
      await this.fetchLeaderboardData();
      this.render();
    });

    eventBus.on(EVENTS.LEADERBOARD_SYNCED, async () => {
      await this.fetchLeaderboardData();
      this.render();
    });

    // Cập nhật định kỳ mỗi khi bộ đếm giờ studyTimer tích tắc
    eventBus.on(EVENTS.STUDY_TIME_TICK, () => {
      this.refreshUserInList();
      this.updateUserCardLive();
    });
  }

  bindEvents() {
    this.container.addEventListener('click', (e) => {
      if (e.target.closest('#btnEmptyLoginLeaderboard')) {
        authManager.signInWithGoogle();
      }
    });
  }

  // Lấy dữ liệu người dùng hiện tại
  getCurrentUserData() {
    const user = auth.currentUser;
    const learnedCount = storage.getLearnedWords().length;
    const studyTimeSeconds = storage.getStudyTime();
    const completedTests = storage.getCompletedTestsCount();
    const streak = storage.getStreak();

    return {
      uid: user ? user.uid : 'guest_current',
      displayName: user ? (user.displayName || 'Học viên') : 'Bạn (Chưa đăng nhập)',
      photoURL: user ? (user.photoURL || '') : '',
      isCurrentUser: true,
      isGuest: !user,
      learnedCount,
      studyTimeSeconds,
      completedTests,
      streak,
      badge: this.calculateBadge(learnedCount, completedTests),
      updatedAt: Date.now()
    };
  }

  calculateBadge(words, tests) {
    if (words >= 250 || tests >= 30) return 'Bậc Thầy Cambridge';
    if (words >= 150 || tests >= 15) return 'Chiến Binh Bứt Phá';
    if (words >= 50 || tests >= 5) return 'Học Viên Tích Cực';
    return 'Tân Binh Khởi Động';
  }

  // Định dạng trạng thái hoạt động trực quan
  formatActivityStatus(user) {
    if (user.isCurrentUser) {
      return {
        isOnline: true,
        text: 'Đang hoạt động'
      };
    }

    const lastActive = user.lastActive || user.updatedAt;
    if (!lastActive) {
      return { isOnline: false, text: 'Hoạt động gần đây' };
    }

    const now = Date.now();
    const target = typeof lastActive === 'number' ? lastActive : new Date(lastActive).getTime();
    const diffMs = Math.max(0, now - target);
    const diffMins = Math.floor(diffMs / (60 * 1000));

    if (diffMins < 5) {
      return {
        isOnline: true,
        text: 'Đang hoạt động'
      };
    }

    if (diffMins < 60) {
      return {
        isOnline: false,
        text: `Hoạt động ${diffMins} phút trước`
      };
    }

    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) {
      return {
        isOnline: false,
        text: `Hoạt động ${diffHours} giờ trước`
      };
    }

    const diffDays = Math.floor(diffHours / 24);
    return {
      isOnline: false,
      text: `Hoạt động ${diffDays} ngày trước`
    };
  }

  // Đồng bộ user hiện tại lên collection 'leaderboard'
  async syncCurrentUserToCloud() {
    const user = auth.currentUser;
    if (!user) return;

    try {
      const profile = this.getCurrentUserData();
      const userRef = doc(db, 'leaderboard', user.uid);
      await setDoc(userRef, {
        uid: user.uid,
        displayName: profile.displayName,
        photoURL: profile.photoURL,
        learnedCount: profile.learnedCount,
        studyTimeSeconds: profile.studyTimeSeconds,
        completedTests: profile.completedTests,
        streak: profile.streak,
        badge: profile.badge,
        updatedAt: Date.now(),
        lastActive: Date.now()
      }, { merge: true });
    } catch (err) {
      console.warn('[Leaderboard] Chưa thể đồng bộ lên Firestore:', err.message);
    }
  }

  // Tải danh sách người dùng THẬT từ Firestore (KHÔNG dùng seeds)
  async fetchLeaderboardData() {
    let cloudUsers = [];

    try {
      const q = query(collection(db, 'leaderboard'), limit(50));
      const snap = await getDocs(q);
      snap.forEach(d => {
        const item = d.data();
        if (item && (item.displayName || item.uid)) {
          cloudUsers.push(item);
        }
      });
      this.isCloudLoaded = true;
    } catch (err) {
      console.warn('[Leaderboard] Chưa thể đọc từ Firestore:', err.message);
      showToast({
        message: 'Chưa thể tải dữ liệu bảng xếp hạng từ đám mây. Đang hiển thị kết quả ngoại tuyến.',
        type: 'warning',
        duration: 4000
      });
    }

    const map = new Map();
    cloudUsers.forEach(u => {
      map.set(u.uid, {
        ...u,
        learnedCount: Number(u.learnedCount) || 0,
        studyTimeSeconds: Number(u.studyTimeSeconds) || 0,
        completedTests: Number(u.completedTests) || 0,
        streak: Number(u.streak) || 1,
        updatedAt: Number(u.updatedAt) || Number(u.lastActive) || 0,
        isCurrentUser: auth.currentUser ? auth.currentUser.uid === u.uid : false
      });
    });

    // Đưa user hiện tại vào map
    const myData = this.getCurrentUserData();
    if (auth.currentUser) {
      map.set(auth.currentUser.uid, {
        ...(map.get(auth.currentUser.uid) || {}),
        ...myData,
        uid: auth.currentUser.uid,
        isCurrentUser: true
      });
    } else {
      // Khách: Chỉ hiển thị nếu đã có học tập
      if (myData.learnedCount > 0 || myData.completedTests > 0 || myData.studyTimeSeconds > 0) {
        map.set(myData.uid, myData);
      }
    }

    this.usersList = Array.from(map.values());
  }

  refreshUserInList() {
    const myData = this.getCurrentUserData();
    const idx = this.usersList.findIndex(u => u.uid === myData.uid || u.isCurrentUser);
    if (idx !== -1) {
      this.usersList[idx] = { ...this.usersList[idx], ...myData };
    } else {
      if (auth.currentUser || myData.learnedCount > 0 || myData.completedTests > 0 || myData.studyTimeSeconds > 0) {
        this.usersList.push(myData);
      }
    }
  }

  getSortedList() {
    const list = [...this.usersList];
    list.sort((a, b) => {
      // 1. Số từ vựng đã học nhiều hơn lên trước
      if (b.learnedCount !== a.learnedCount) {
        return b.learnedCount - a.learnedCount;
      }
      // 2. Nếu bằng nhau: ai đạt được sớm hơn (updatedAt nhỏ hơn) được đặt lên đầu
      const timeA = a.updatedAt || Infinity;
      const timeB = b.updatedAt || Infinity;
      return timeA - timeB;
    });
    return list;
  }

  // formatStudyTime is now imported from utils/format.js

  renderSkeleton() {
    if (!this.container) return;
    this.container.innerHTML = `
      <div class="leaderboard-card-wrapper leaderboard-skeleton-wrapper">
        <!-- HEADER -->
        <div class="leaderboard-header">
          <div class="leaderboard-title-group">
            <h3>Những chú ong chăm chỉ</h3>
            <p>Vinh danh những học viên xuất sắc và kiên trì nhất cộng đồng mỗi ngày.</p>
          </div>
        </div>

        <!-- 3D PODIUM SKELETON -->
        <div class="podium-container">
          <!-- HẠNG 2 (BẠC) -->
          <div class="podium-column podium-silver podium-skeleton">
            <div class="podium-avatar-box skeleton-avatar-box">
              <div class="skeleton-shimmer skeleton-avatar-circle"></div>
            </div>
            <div class="skeleton-shimmer skeleton-user-name"></div>
            <div class="skeleton-shimmer skeleton-user-tag"></div>
            <div class="podium-main-stat">
              <div class="skeleton-shimmer skeleton-stat-words"></div>
              <div class="skeleton-shimmer skeleton-stat-extra"></div>
            </div>
            <div class="podium-pedestal pedestal-silver">
              <span class="pedestal-rank">2</span>
            </div>
          </div>

          <!-- HẠNG 1 (VÀNG) -->
          <div class="podium-column podium-gold podium-skeleton">
            <div class="podium-crown" style="opacity: 0.6;">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="#FFCB08" stroke="#B78103" stroke-width="1.5">
                <polygon points="12 2 15 8.5 22 9.5 17 14.5 18.5 21.5 12 18 5.5 21.5 7 14.5 2 9.5 9 8.5 12 2"/>
              </svg>
            </div>
            <div class="podium-avatar-box skeleton-avatar-box">
              <div class="skeleton-shimmer skeleton-avatar-circle"></div>
            </div>
            <div class="skeleton-shimmer skeleton-user-name"></div>
            <div class="skeleton-shimmer skeleton-user-tag"></div>
            <div class="podium-main-stat">
              <div class="skeleton-shimmer skeleton-stat-words"></div>
              <div class="skeleton-shimmer skeleton-stat-extra"></div>
            </div>
            <div class="podium-pedestal pedestal-gold">
              <span class="pedestal-rank">1</span>
            </div>
          </div>

          <!-- HẠNG 3 (ĐỒNG) -->
          <div class="podium-column podium-bronze podium-skeleton">
            <div class="podium-avatar-box skeleton-avatar-box">
              <div class="skeleton-shimmer skeleton-avatar-circle"></div>
            </div>
            <div class="skeleton-shimmer skeleton-user-name"></div>
            <div class="skeleton-shimmer skeleton-user-tag"></div>
            <div class="podium-main-stat">
              <div class="skeleton-shimmer skeleton-stat-words"></div>
              <div class="skeleton-shimmer skeleton-stat-extra"></div>
            </div>
            <div class="podium-pedestal pedestal-bronze">
              <span class="pedestal-rank">3</span>
            </div>
          </div>
        </div>

        <!-- TOP 4 - 6 SKELETON LIST -->
        <div class="leaderboard-list">
          <div class="leaderboard-row skeleton-row">
            <div class="row-rank"><div class="skeleton-shimmer skeleton-rank-text"></div></div>
            <div class="row-user">
              <div class="skeleton-shimmer skeleton-avatar-sm"></div>
              <div class="row-user-details">
                <div class="skeleton-shimmer skeleton-line-name"></div>
                <div class="skeleton-shimmer skeleton-line-badge"></div>
              </div>
            </div>
            <div class="row-stat-primary">
              <div class="skeleton-shimmer skeleton-stat-primary"></div>
            </div>
            <div class="row-sub-stats">
              <div class="skeleton-shimmer skeleton-stat-sub"></div>
            </div>
          </div>

          <div class="leaderboard-row skeleton-row">
            <div class="row-rank"><div class="skeleton-shimmer skeleton-rank-text"></div></div>
            <div class="row-user">
              <div class="skeleton-shimmer skeleton-avatar-sm"></div>
              <div class="row-user-details">
                <div class="skeleton-shimmer skeleton-line-name" style="width: 110px;"></div>
                <div class="skeleton-shimmer skeleton-line-badge" style="width: 70px;"></div>
              </div>
            </div>
            <div class="row-stat-primary">
              <div class="skeleton-shimmer skeleton-stat-primary" style="width: 65px;"></div>
            </div>
            <div class="row-sub-stats">
              <div class="skeleton-shimmer skeleton-stat-sub" style="width: 105px;"></div>
            </div>
          </div>

          <div class="leaderboard-row skeleton-row">
            <div class="row-rank"><div class="skeleton-shimmer skeleton-rank-text"></div></div>
            <div class="row-user">
              <div class="skeleton-shimmer skeleton-avatar-sm"></div>
              <div class="row-user-details">
                <div class="skeleton-shimmer skeleton-line-name" style="width: 125px;"></div>
                <div class="skeleton-shimmer skeleton-line-badge" style="width: 75px;"></div>
              </div>
            </div>
            <div class="row-stat-primary">
              <div class="skeleton-shimmer skeleton-stat-primary" style="width: 70px;"></div>
            </div>
            <div class="row-sub-stats">
              <div class="skeleton-shimmer skeleton-stat-sub" style="width: 115px;"></div>
            </div>
          </div>
        </div>

        <!-- MY RANK SKELETON BANNER -->
        <div class="my-rank-banner leaderboard-skeleton-banner">
          <div class="my-rank-left">
            <div class="my-rank-pos" style="opacity: 0.6;">#-</div>
            <div class="skeleton-shimmer skeleton-banner-avatar"></div>
            <div class="my-rank-info">
              <div class="skeleton-shimmer skeleton-banner-name"></div>
              <div class="skeleton-shimmer skeleton-banner-badge"></div>
            </div>
          </div>
          <div class="my-rank-stats">
            <div class="stat-bubble">
              <div class="skeleton-shimmer skeleton-stat-label"></div>
              <div class="skeleton-shimmer skeleton-stat-val"></div>
            </div>
            <div class="stat-bubble">
              <div class="skeleton-shimmer skeleton-stat-label" style="width: 58px;"></div>
              <div class="skeleton-shimmer skeleton-stat-val" style="width: 50px;"></div>
            </div>
            <div class="stat-bubble">
              <div class="skeleton-shimmer skeleton-stat-label"></div>
              <div class="skeleton-shimmer skeleton-stat-val" style="width: 35px;"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  render() {
    if (!this.container) return;

    const sorted = this.getSortedList();
    const myData = this.getCurrentUserData();
    const myRankIdx = sorted.findIndex(u => u.uid === myData.uid || u.isCurrentUser);
    const myRank = myRankIdx !== -1 ? myRankIdx + 1 : '-';

    // Trường hợp hoàn toàn chưa có ai trên bảng xếp hạng
    if (sorted.length === 0) {
      this.container.innerHTML = `
        <div class="leaderboard-card-wrapper">
          <div class="leaderboard-header">
            <div class="leaderboard-title-group">
           <h3>Những chú ong chăm chỉ</h3>
              <p>Vinh danh những học viên xuất sắc và kiên trì nhất cộng đồng mỗi ngày.</p>
            </div>
          </div>

          <div class="leaderboard-empty-card">
            <div class="leaderboard-empty-icon">
              <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polygon points="12 2 15 8.5 22 9.5 17 14.5 18.5 21.5 12 18 5.5 21.5 7 14.5 2 9.5 9 8.5 12 2"/></svg>
            </div>
            <h4>Chưa có học viên nào trên bảng vàng!</h4>
            <p>Dữ liệu đua top được cập nhật trực tiếp từ người dùng thực tế. Hãy đăng nhập và bắt đầu học từ vựng để ghi tên mình lên vị trí Quán quân Top 1 ngay hôm nay!</p>
            <button class="btn-3d-green" id="btnEmptyLoginLeaderboard">
              Đăng Nhập Google Để Đua Top
            </button>
          </div>

          ${this.renderMyRankBanner(myData, myRank)}
        </div>
      `;
      return;
    }

    const top1 = sorted[0] || null;
    const top2 = sorted[1] || null;
    const top3 = sorted[2] || null;
    const restList = sorted.slice(3, 20);

    this.container.innerHTML = `
      <div class="leaderboard-card-wrapper">
        <!-- HEADER -->
        <div class="leaderboard-header">
          <div class="leaderboard-title-group">
            <h3>Những chú ong chăm chỉ</h3>
            <p>Vinh danh những học viên xuất sắc và kiên trì nhất cộng đồng mỗi ngày.</p>
          </div>
        </div>

        <!-- 3D PODIUM (TOP 3) -->
        <div class="podium-container">
          <!-- HẠNG 2 (BẠC) -->
          ${this.renderPodiumStep(top2, 2, 'silver')}

          <!-- HẠNG 1 (VÀNG) -->
          ${this.renderPodiumStep(top1, 1, 'gold')}

          <!-- HẠNG 3 (ĐỒNG) -->
          ${this.renderPodiumStep(top3, 3, 'bronze')}
        </div>

        <!-- TOP 4+ LIST -->
        ${restList.length > 0 ? `
          <div class="leaderboard-list">
            ${restList.map((user, idx) => this.renderListItem(user, idx + 4)).join('')}
          </div>
        ` : ''}

        <!-- MY RANK FIXED CARD -->
        ${this.renderMyRankBanner(myData, myRank)}
      </div>
    `;
  }

  renderPodiumStep(user, rank, type) {
    if (!user) {
      return this.renderEmptyPodiumStep(rank, type);
    }

    const isMe = user.isCurrentUser;
    const crownSvg = type === 'gold' ? `
      <div class="podium-crown">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="#FFCB08" stroke="#B78103" stroke-width="1.5">
          <polygon points="12 2 15 8.5 22 9.5 17 14.5 18.5 21.5 12 18 5.5 21.5 7 14.5 2 9.5 9 8.5 12 2"/>
        </svg>
      </div>
    ` : '';

    const medalSvg = type === 'gold' ? `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFCB08" stroke="#B78103" stroke-width="1.5">
        <circle cx="12" cy="8" r="6"/>
        <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
      </svg>
    ` : type === 'silver' ? `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="#CFD8DC" stroke="#78909C" stroke-width="1.5">
        <circle cx="12" cy="8" r="6"/>
        <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
      </svg>
    ` : `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="#D7CCC8" stroke="#8D6E63" stroke-width="1.5">
        <circle cx="12" cy="8" r="6"/>
        <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
      </svg>
    `;

    return `
      <div class="podium-column podium-${type} ${isMe ? 'is-current-user' : ''}">
        ${crownSvg}
        <div class="podium-avatar-box">
          ${user.photoURL ? `<img src="${sanitizeUrl(user.photoURL)}" alt="${escapeHtml(user.displayName)}" class="avatar-circle">` : `<div class="avatar-placeholder">${escapeHtml((user.displayName || 'U').charAt(0))}</div>`}
          <span class="podium-medal-badge medal-${type}">${medalSvg}</span>
        </div>

        <div class="podium-user-name" title="${escapeHtml(user.displayName)}">${escapeHtml(user.displayName)} ${isMe ? '<span class="tag-you">(Bạn)</span>' : ''}</div>
        <div class="podium-user-tag ${this.formatActivityStatus(user).isOnline ? 'status-online' : 'status-offline'}">
          <span class="status-indicator-dot"></span>
          <span>${this.formatActivityStatus(user).text}</span>
        </div>

        <div class="podium-main-stat">
          <div class="podium-stat-words"><strong>${user.learnedCount}</strong> <small>từ vựng</small></div>
          <div class="podium-stat-extra">
            <span class="extra-item">${formatStudyTime(user.studyTimeSeconds)}</span>
            <span class="extra-dot">•</span>
            <span class="extra-item">${user.completedTests} bài test</span>
          </div>
        </div>

        <!-- Bục 3D -->
        <div class="podium-pedestal pedestal-${type}">
          <span class="pedestal-rank">${rank}</span>
        </div>
      </div>
    `;
  }

  renderEmptyPodiumStep(rank, type) {
    return `
      <div class="podium-column podium-${type} podium-empty">
        <div class="podium-avatar-box">
          <div class="avatar-placeholder empty-slot">?</div>
        </div>
        <div class="podium-user-name">Đang chờ...</div>
        <div class="podium-user-tag status-offline">
          <span>Vị trí còn trống</span>
        </div>
        <div class="podium-main-stat">
          <div class="podium-stat-words"><strong>---</strong></div>
          <div class="podium-stat-extra">
            <span>Học ngay để nhận #${rank}</span>
          </div>
        </div>
        <div class="podium-pedestal pedestal-${type}">
          <span class="pedestal-rank">${rank}</span>
        </div>
      </div>
    `;
  }

  renderListItem(user, rank) {
    const isMe = user.isCurrentUser;
    return `
      <div class="leaderboard-row ${isMe ? 'is-current-user' : ''}">
        <div class="row-rank">#${rank}</div>
        
        <div class="row-user">
          <div class="row-avatar-box">
            ${user.photoURL ? `<img src="${sanitizeUrl(user.photoURL)}" alt="${escapeHtml(user.displayName)}" class="avatar-circle-sm">` : `<div class="avatar-placeholder-sm">${escapeHtml((user.displayName || 'U').charAt(0))}</div>`}
          </div>
          <div class="row-user-details">
            <span class="row-name">${escapeHtml(user.displayName)} ${isMe ? '<span class="tag-you">(Bạn)</span>' : ''}</span>
            <span class="row-badge ${this.formatActivityStatus(user).isOnline ? 'status-online' : 'status-offline'}">
              <span class="status-indicator-dot"></span>
              ${this.formatActivityStatus(user).text}
            </span>
          </div>
        </div>

        <div class="row-stat-primary">
          ${this.getMainStatHtml(user)}
        </div>

        <div class="row-sub-stats">
          ${this.getSubStatsText(user)}
        </div>
      </div>
    `;
  }

  renderMyRankBanner(myData, myRank) {
    return `
      <div class="my-rank-banner ${myData.isCurrentUser ? 'active-user' : ''}" id="myRankBanner">
        <div class="my-rank-left">
          <div class="my-rank-pos">#${myRank}</div>
          <div class="my-rank-avatar-wrap">
            ${myData.photoURL ? `<img src="${sanitizeUrl(myData.photoURL)}" alt="Avatar" class="avatar-circle">` : `<div class="avatar-placeholder">${escapeHtml((myData.displayName || 'B').charAt(0))}</div>`}
          </div>
          <div class="my-rank-info">
            <div class="my-rank-name">
              <strong>${escapeHtml(myData.displayName)}</strong>
            </div>
            <div class="my-rank-badge status-online">
              <span class="status-indicator-dot"></span>
              Đang hoạt động
            </div>
          </div>
        </div>

        <div class="my-rank-stats">
          <div class="stat-bubble">
            <span class="stat-label">Đã học</span>
            <strong class="stat-val">${myData.learnedCount} từ</strong>
          </div>
          <div class="stat-bubble">
            <span class="stat-label">Thời gian</span>
            <strong class="stat-val">${formatStudyTime(myData.studyTimeSeconds)}</strong>
          </div>
          <div class="stat-bubble">
            <span class="stat-label">Bài test</span>
            <strong class="stat-val">${myData.completedTests} bài</strong>
          </div>
        </div>
      </div>
    `;
  }

  getMainStatHtml(user) {
    return `<strong>${user.learnedCount}</strong> <small>từ vựng</small>`;
  }

  getSubStatsText(user) {
    return `${formatStudyTime(user.studyTimeSeconds)} &nbsp;•&nbsp; ${user.completedTests} bài test`;
  }

  updateUserCardLive() {
    const banner = document.getElementById('myRankBanner');
    if (!banner) return;
    const myData = this.getCurrentUserData();
    const statVals = banner.querySelectorAll('.stat-val');
    if (statVals.length >= 3) {
      statVals[0].textContent = `${myData.learnedCount} từ`;
      statVals[1].textContent = formatStudyTime(myData.studyTimeSeconds);
      statVals[2].textContent = `${myData.completedTests} bài`;
    }
  }
}

// Khởi tạo khi DOM sẵn sàng
function bootLeaderboard() {
  new LeaderboardController();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootLeaderboard);
} else {
  bootLeaderboard();
}
