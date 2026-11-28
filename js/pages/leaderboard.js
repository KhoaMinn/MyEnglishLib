// ==========================================================================
// MYENGLISHLIB - REALTIME LEADERBOARD (REAL USERS ONLY)
// Bảng Vàng Đua Top người dùng thật từ Firestore
// Hoàn toàn không hardcode dữ liệu mẫu
// ==========================================================================

import { db, auth } from '../core/firebase.js';
import {
  collection,
  getDocs,
  getCountFromServer,
  query,
  where,
  orderBy,
  limit
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { storage } from '../core/storage.js';
import { authManager } from '../core/auth.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { formatStudyTime } from '../utils/format.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { showToast } from '../components/notification-modal.js';
import {
  sortEntries,
  rankOf,
  rankFromGreaterCount,
  toMillis,
  isOnline,
  minutesSinceActive,
  createThrottle
} from '../core/leaderboard-rank.js';

const PAGE_SIZE = 50;                 // số hàng tải mỗi lần (chỉ hiển thị top 20)
const REFETCH_INTERVAL_MS = 60 * 1000; // LEADERBOARD_SYNCED: tối đa 1 lần tải lại mỗi phút

class LeaderboardController {
  constructor() {
    this.container = document.getElementById('leaderboardSection');
    this.usersList = [];
    this.remoteRank = null;   // hạng của tôi khi không nằm trong trang đã tải (đếm từ server)
    this.meExcluded = false;  // true: tôi nằm ngoài trang -> không đưa vào usersList
    this.fetchSeq = 0;        // bỏ kết quả của lần tải cũ hơn
    this.ready = false;       // đã có kết quả tải đầu tiên

    this.init();
  }

  async init() {
    if (!this.container) return;

    this.bindEvents();
    if (!this.container.querySelector('.leaderboard-skeleton-wrapper')) {
      this.renderSkeleton();
    }

    // Đăng ký listener TRƯỚC lần tải đầu để không bỏ lỡ sự kiện đến trong lúc tải
    const throttledRefetch = createThrottle(() => this.refetchAndRender(), REFETCH_INTERVAL_MS);

    eventBus.on(EVENTS.TEST_COMPLETED, () => {
      this.refreshUserInList();
      if (this.ready) this.render();
    });

    eventBus.on(EVENTS.AUTH_STATE_CHANGED, () => {
      this.refetchAndRender();
    });

    eventBus.on(EVENTS.LEADERBOARD_SYNCED, () => {
      throttledRefetch.call();
    });

    // Cập nhật định kỳ mỗi khi bộ đếm giờ studyTimer tích tắc
    eventBus.on(EVENTS.STUDY_TIME_TICK, () => {
      this.refreshUserInList();
      if (this.ready) this.updateUserCardLive();
    });

    await this.refetchAndRender();
  }

  async refetchAndRender() {
    const seq = ++this.fetchSeq;
    await this.fetchLeaderboardData(seq);
    if (seq !== this.fetchSeq) return; // đã có lần tải mới hơn
    this.ready = true;
    this.render();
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

    const id = user ? user.uid : 'guest_current';
    return {
      id,
      uid: id,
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
    if (user.isCurrentUser || isOnline(user)) {
      return {
        isOnline: true,
        text: 'Đang hoạt động'
      };
    }

    // null: không có mốc hợp lệ (thiếu, hoặc nằm ở tương lai -> bỏ qua)
    const diffMins = minutesSinceActive(user);
    if (diffMins === null) {
      return { isOnline: false, text: 'Hoạt động gần đây' };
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

  // Document Firestore -> hàng hiển thị. Định danh theo doc id (KHÔNG tin field `uid` trong body).
  toRow(id, item, currentUid) {
    return {
      ...item,
      id,
      uid: id,
      displayName: String(item.displayName || 'Học viên').slice(0, 100),
      learnedCount: Number(item.learnedCount) || 0,
      studyTimeSeconds: Number(item.studyTimeSeconds) || 0,
      completedTests: Number(item.completedTests) || 0,
      streak: Number(item.streak) || 1,
      updatedAt: toMillis(item.updatedAt),
      lastActive: toMillis(item.lastActive),
      isCurrentUser: currentUid ? id === currentUid : false
    };
  }

  // Hạng của người có `learnedCount` = n khi nằm ngoài trang đã tải: 1 + số người có điểm cao hơn.
  // (Không tách hoà theo thời gian học vì cần composite index; nên có thể cao hơn thực tế vài bậc.)
  async countRankAbove(n) {
    try {
      const q = query(collection(db, 'leaderboard'), where('learnedCount', '>', n));
      const snap = await getCountFromServer(q);
      return rankFromGreaterCount(snap.data().count);
    } catch (err) {
      console.warn('[Leaderboard] Chưa thể tính hạng của bạn:', err.message);
      return null;
    }
  }

  // Tải top người dùng THẬT từ Firestore (KHÔNG dùng seeds)
  async fetchLeaderboardData(seq = this.fetchSeq) {
    const uid = auth.currentUser ? auth.currentUser.uid : null;
    const rows = [];
    let pageFull = false;

    try {
      const q = query(collection(db, 'leaderboard'), orderBy('learnedCount', 'desc'), limit(PAGE_SIZE));
      const snap = await getDocs(q);
      snap.forEach(d => {
        const item = d.data();
        if (item && item.displayName) rows.push(this.toRow(d.id, item, uid));
      });
      pageFull = snap.size >= PAGE_SIZE;
    } catch (err) {
      console.warn('[Leaderboard] Chưa thể đọc từ Firestore:', err.message);
      if (this.ready) return; // giữ dữ liệu cũ thay vì xoá bảng
      showToast({
        message: 'Chưa thể tải dữ liệu bảng xếp hạng từ đám mây. Đang hiển thị kết quả ngoại tuyến.',
        type: 'warning',
        duration: 4000
      });
    }

    const map = new Map(rows.map(r => [r.id, r]));
    const myData = this.getCurrentUserData();
    const hasProgress = myData.learnedCount > 0 || myData.completedTests > 0 || myData.studyTimeSeconds > 0;
    let meExcluded = false;
    let remoteRank = null;

    if (uid || hasProgress) {
      // Điểm thấp hơn hàng cuối của trang đầy -> hạng thật nằm ngoài trang, hỏi server
      const lastLearned = rows.length ? rows[rows.length - 1].learnedCount : 0;
      if (!map.has(myData.id) && pageFull && myData.learnedCount <= lastLearned) {
        meExcluded = true;
        remoteRank = await this.countRankAbove(myData.learnedCount);
      } else {
        map.set(myData.id, {
          ...(map.get(myData.id) || {}),
          ...myData,
          isCurrentUser: true
        });
      }
    }

    if (seq !== this.fetchSeq) return; // có lần tải mới hơn, bỏ kết quả này
    this.usersList = Array.from(map.values());
    this.meExcluded = meExcluded;
    this.remoteRank = remoteRank;
  }

  refreshUserInList() {
    const myData = this.getCurrentUserData();
    const idx = this.usersList.findIndex(u => u.id === myData.id);
    if (idx !== -1) {
      this.usersList[idx] = { ...this.usersList[idx], ...myData };
    } else if (!this.meExcluded) {
      if (auth.currentUser || myData.learnedCount > 0 || myData.completedTests > 0 || myData.studyTimeSeconds > 0) {
        this.usersList.push(myData);
      }
    }
  }

  getSortedList() {
    return sortEntries(this.usersList);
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
    // Trong trang đã tải thì lấy theo vị trí; ngoài trang thì dùng hạng đếm từ server
    const myRank = rankOf(sorted, myData.id) ?? this.remoteRank ?? '-';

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
