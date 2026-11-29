// ==========================================================================
// MYENGLISHLIB - PHÒNG CHỜ CHƠI CHUNG 2 NGƯỜI
// Tạo phòng / thấy phòng người kia đang chờ / vào chơi. Khi đủ hai người, chủ phòng
// bấm giờ (giờ server) và cả hai chuyển sang DuelRainEngine trong cùng container.
//
// Mỗi màn (phòng chờ / chờ khách / đang vào phòng / lượt chơi) có một "thế hệ" (this.gen).
// Rời màn thì thế hệ tăng, mọi việc bất đồng bộ của màn cũ thấy thế hệ đổi thì tự dừng.
// ==========================================================================

import { auth, onAuthStateChanged } from '../core/firebase.js';
import { authManager } from '../core/auth.js';
import {
  createRoom, watchWaitingRooms, watchRoom, joinRoom, leaveRoom, startRoom, cancelRoom,
  heartbeatRoom, measureClockOffset, currentPlayer, findMyPlayingRooms, HEARTBEAT_MS
} from '../core/duel.js';
import { DuelRainEngine } from './duel-rain.js';
import { acceptedAnswers, canRejoinDuel, duelTimeLeftMs, DUEL_TILE_COUNT } from './word-rain-rules.js';
import { shuffle } from '../utils/shuffle.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { ICONS } from '../utils/icons.js';
import { showToast } from '../components/notification-modal.js';
import { notifySystem } from '../components/system-notify.js';

const MIN_WORDS = 12;
const GUEST_WAIT_MS = 20 * 1000;      // khách chờ chủ phòng bắt đầu tối đa 20 giây
const OFFSET_TIMEOUT_MS = 2500;       // đo lệch giờ quá lâu thì dùng 0 (đồng hồ máy thường đã đồng bộ)

/** Lỗi Firestore → câu báo dễ hiểu, kèm mã lỗi để lần sau biết ngay nguyên nhân */
function duelErrorText(e, fallback) {
  if (e?.code === 'permission-denied') {
    return `${fallback} Tài khoản có thể vừa đổi ở tab khác, hãy tải lại trang.`;
  }
  if (e?.code === 'unavailable' || e?.code === 'deadline-exceeded' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return 'Mất kết nối mạng. Kiểm tra mạng rồi thử lại.';
  }
  const detail = e?.code || e?.message;
  return detail ? `${fallback} (lỗi: ${String(detail).slice(0, 80)})` : fallback;
}

function avatarHtml(name, photo) {
  const url = sanitizeUrl(photo);
  const initial = escapeHtml((name || '?').trim().charAt(0).toUpperCase());
  return url
    ? `<img class="wr-avatar" src="${escapeHtml(url)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="wr-avatar wr-avatar-fallback">${initial}</span>`;
}

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'vừa xong';
  return `${Math.round(s / 60)} phút trước`;
}

const waitingHtml = (title, desc, buttonId, buttonLabel) => `
  <div class="wr-lobby"><div class="wr-lobby-card">
    <div class="wr-lobby-head">
      <span class="wr-waiting-dots" aria-hidden="true"><span></span><span></span><span></span></span>
      <h3 class="wr-lobby-title">${title}</h3>
      ${desc ? `<p class="wr-lobby-desc">${desc}</p>` : ''}
    </div>
    ${buttonId ? `<button type="button" class="btn-3d-secondary" id="${buttonId}">${buttonLabel}</button>` : ''}
  </div></div>`;

export class DuelLobby {
  /**
   * @param {HTMLElement} container
   * @param {{ allWords: Array, words: Array, scopeLabel: string, onReconfigure?: Function, onComplete?: Function }} options
   *   words: từ của phạm vi đang chọn (chủ phòng lấy từ đây); scopeLabel: mô tả phạm vi
   */
  constructor(container, options) {
    this.container = container;
    this.allWords = options.allWords || [];
    this.words = (options.words || []).filter(w => acceptedAnswers(w.word).length > 0);
    this.scopeLabel = options.scopeLabel || '';
    this.onReconfigure = options.onReconfigure || null;
    this.onComplete = options.onComplete || null;
    this.gen = 0;
    this.unsubs = [];
    this.timers = new Set();
    this.engine = null;
    this.myRoomId = null;        // phòng mình đang làm chủ (đang chờ) — huỷ khi rời trang
    this.joinedRoomId = null;    // phòng mình đang làm khách (chưa bắt đầu) — rời khi rời trang
    this.uid = auth.currentUser?.uid || null;
    this._onLeave = () => this.abandonRooms();
    this._onPageShow = (e) => { if (e.persisted) this.show(); };
    window.addEventListener('pagehide', this._onLeave);
    window.addEventListener('pageshow', this._onPageShow);
    // Firebase dùng chung phiên đăng nhập cho mọi tab: đăng nhập tài khoản khác ở tab khác
    // sẽ đổi luôn tài khoản ở tab này → dừng ngay thay vì chạy tiếp với vai trò cũ.
    this.unsubAuth = onAuthStateChanged(auth, (user) => {
      const uid = user?.uid || null;
      if (uid === this.uid) return;
      const hadRole = !!(this.myRoomId || this.joinedRoomId || this.engine);
      this.uid = uid;
      if (hadRole) this.renderAccountChanged();
      else this.show();
    });
  }

  destroy() {
    this.gen++;
    this.clearWatchers();
    this.engine?.destroy();
    this.engine = null;
    this.abandonRooms();
    window.removeEventListener('pagehide', this._onLeave);
    window.removeEventListener('pageshow', this._onPageShow);
    this.unsubAuth?.();
  }

  abandonRooms() {
    if (this.myRoomId) cancelRoom(this.myRoomId);
    if (this.joinedRoomId) leaveRoom(this.joinedRoomId);
    this.myRoomId = null;
    this.joinedRoomId = null;
  }

  clearWatchers() {
    this.unsubs.forEach(u => { try { u(); } catch (e) {} });
    this.unsubs = [];
    this.timers.forEach(t => { clearTimeout(t); clearInterval(t); });
    this.timers.clear();
  }

  /** Sang màn mới: dừng mọi thứ của màn cũ, trả về thế hệ của màn mới */
  enterScreen() {
    this.gen++;
    this.clearWatchers();
    this.engine?.destroy();
    this.engine = null;
    this.topBar(true);
    return this.gen;
  }

  topBar(show) {
    const bar = this.container.closest('section')?.querySelector('.exercise-top-bar');
    if (bar) bar.style.display = show ? '' : 'none';
  }

  // ---------------------------------------------------------------- màn phòng chờ
  show() {
    this.abandonRooms();
    const gen = this.enterScreen();
    if (!auth.currentUser) return this.renderLogin();

    this.container.innerHTML = `
      <div class="wr-lobby">
        <div class="wr-lobby-card">
          <div class="wr-lobby-head">
            <span class="wr-lobby-icon">${ICONS.users(40, 2.2)}</span>
            <h3 class="wr-lobby-title">Chơi Chung 2 Người</h3>
            <p class="wr-lobby-desc">Cùng một màn mưa, điểm và combo cộng chung. Lượt 2 phút.</p>
          </div>
          <div class="wr-duel-invite wr-rejoin" id="wrDuelRejoin" hidden></div>
          <button type="button" class="btn-3d-primary wr-lobby-create" id="wrDuelCreate">Tạo Phòng</button>
          <p class="wr-lobby-scope">Từ vựng: ${escapeHtml(this.scopeLabel)} · ${this.words.length} từ</p>
          <div class="wr-lobby-section">
            <div class="wr-lobby-section-title">Phòng đang chờ</div>
            <div id="wrDuelRooms"><div class="wr-rank-loading"><span></span></div></div>
          </div>
        </div>
      </div>`;
    this.container.querySelector('#wrDuelCreate').addEventListener('click', () => this.create());

    this.unsubs.push(watchWaitingRooms(rooms => {
      if (gen === this.gen) this.renderRooms(rooms);
    }, (e) => {
      console.error('[Team] Không tải được phòng chờ:', e);
      const box = this.container.querySelector('#wrDuelRooms');
      if (box && gen === this.gen) box.innerHTML = `<p class="wr-rank-note">${escapeHtml(duelErrorText(e, 'Chưa tải được danh sách phòng.'))}</p>`;
    }));
    this.offerRejoin(gen);
  }

  /** Có lượt đang chơi dở (vừa tải lại trang / lỡ đóng tab) → hiện nút Vào Lại */
  async offerRejoin(gen) {
    let room = null;
    try {
      room = (await findMyPlayingRooms()).find(r => canRejoinDuel(r.startedAtMs, Date.now())) || null;
    } catch (e) {
      console.warn('[Team] Không kiểm tra được lượt đang chơi dở:', e?.code || e?.message);
    }
    const box = this.container.querySelector('#wrDuelRejoin');
    if (!room || gen !== this.gen || !box) return;
    const uid = auth.currentUser?.uid;
    const mateName = room.hostUid === uid ? room.guestName : room.hostName;
    const secs = () => Math.max(0, Math.floor(duelTimeLeftMs(room.startedAtMs, Date.now()) / 1000));
    box.hidden = false;
    box.innerHTML = `
      <span>${ICONS.users(18)} Lượt chơi với <strong>${escapeHtml(mateName || 'đồng đội')}</strong> còn <strong id="wrRejoinLeft">${secs()}</strong> giây</span>
      <button type="button" class="btn-3d-primary" id="wrDuelRejoinBtn">Vào Lại</button>`;
    box.querySelector('#wrDuelRejoinBtn').addEventListener('click', () => this.rejoin(room));
    // đếm lùi; hết thời gian vào lại thì ẩn
    const tick = setInterval(() => {
      if (gen !== this.gen) return;
      if (!canRejoinDuel(room.startedAtMs, Date.now())) { box.hidden = true; clearInterval(tick); return; }
      const left = box.querySelector('#wrRejoinLeft');
      if (left) left.textContent = secs();
    }, 1000);
    this.timers.add(tick);
  }

  rejoin(room) {
    if (!canRejoinDuel(room.startedAtMs, Date.now())) {
      showToast({ message: 'Lượt chơi đó đã sắp hết giờ.', type: 'warning' });
      this.show();
      return;
    }
    const gen = this.enterScreen();
    this.container.innerHTML = waitingHtml('Đang vào lại lượt chơi…', '', null, '');
    this.playWhenSynced(room, gen);
  }

  renderLogin() {
    this.container.innerHTML = `
      <div class="wr-lobby">
        <div class="wr-lobby-card">
          <div class="wr-lobby-head">
            <span class="wr-lobby-icon">${ICONS.users(40, 2.2)}</span>
            <h3 class="wr-lobby-title">Chơi Chung 2 Người</h3>
            <p class="wr-lobby-desc">Cần đăng nhập để hai người tìm thấy nhau và cùng ghi điểm.</p>
          </div>
          <button type="button" class="btn-3d-primary wr-lobby-create" id="wrDuelLogin">Đăng Nhập</button>
        </div>
      </div>`;
    this.container.querySelector('#wrDuelLogin').addEventListener('click', async () => {
      try { await authManager.signInWithGoogle(); } catch (e) { /* authManager tự báo lỗi */ }
    });
  }

  /** Tài khoản đổi giữa chừng (thường do đăng nhập tài khoản khác ở tab khác) */
  renderAccountChanged() {
    this.myRoomId = null;        // phiên đã đổi nên không còn quyền huỷ/rời phòng cũ
    this.joinedRoomId = null;
    this.enterScreen();
    this.container.innerHTML = `
      <div class="wr-lobby">
        <div class="wr-lobby-card">
          <div class="wr-lobby-head">
            <span class="wr-lobby-icon">${ICONS.users(40, 2.2)}</span>
            <h3 class="wr-lobby-title">Tài khoản vừa thay đổi</h3>
            <p class="wr-lobby-desc">Tab khác vừa đăng nhập hoặc đăng xuất. Hai người cần hai máy, hoặc một người dùng cửa sổ ẩn danh.</p>
          </div>
          <button type="button" class="btn-3d-primary wr-lobby-create" id="wrDuelReload">Tải Lại Trang</button>
        </div>
      </div>`;
    this.container.querySelector('#wrDuelReload').addEventListener('click', () => window.location.reload());
  }

  renderRooms(rooms) {
    const box = this.container.querySelector('#wrDuelRooms');
    if (!box) return;
    const uid = auth.currentUser?.uid;
    this.myWaitingRooms = rooms.filter(r => r.hostUid === uid).map(r => r.id);
    // mỗi người chỉ hiện phòng mới nhất (danh sách đã xếp mới → cũ)
    const seenHost = new Set();
    const others = rooms.filter(r => r.hostUid !== uid && !r.guestUid && !seenHost.has(r.hostUid) && seenHost.add(r.hostUid));
    if (!others.length) {
      box.innerHTML = '<p class="wr-rank-note">Chưa có phòng nào. Tạo phòng rồi rủ người kia vào nhé.</p>';
      return;
    }
    box.innerHTML = `<ul class="wr-room-list">${others.map(r => `
      <li class="wr-room-row">
        ${avatarHtml(r.hostName, r.hostPhoto)}
        <div class="wr-room-info">
          <strong>${escapeHtml(r.hostName || 'Học viên')} đang chờ chơi chung</strong>
          <span>${escapeHtml(r.scopeLabel || '')} · ${ago(r.createdAtMs)}</span>
        </div>
        <button type="button" class="btn-3d-primary wr-room-join" data-room="${escapeHtml(r.id)}">Vào Chơi</button>
      </li>`).join('')}</ul>`;
    box.querySelectorAll('.wr-room-join').forEach(btn =>
      btn.addEventListener('click', () => this.join(btn.dataset.room)));
  }

  // ---------------------------------------------------------------- chủ phòng
  /** @param {number[]} [wordIds] dùng lại danh sách từ của lượt trước (Chơi Lại) */
  async create(wordIds) {
    const ids = wordIds?.length ? wordIds : null;
    if (!ids && this.words.length < MIN_WORDS) {
      showToast({ message: `Cần ít nhất ${MIN_WORDS} từ, phạm vi này chỉ có ${this.words.length}. Chọn phạm vi rộng hơn.`, type: 'warning', duration: 4500 });
      return;
    }
    const gen = this.gen;
    const btn = this.container.querySelector('#wrDuelCreate');
    if (btn) btn.disabled = true;
    try {
      (this.myWaitingRooms || []).forEach(id => cancelRoom(id));   // dọn phòng chờ cũ của chính mình
      const roomId = await createRoom({
        wordIds: ids || shuffle(this.words).slice(0, DUEL_TILE_COUNT + 10).map(w => w.id),
        scopeLabel: this.scopeLabel
      });
      if (gen !== this.gen) { cancelRoom(roomId); return; }       // đã rời màn trong lúc tạo
      this.waitAsHost(roomId);
    } catch (e) {
      console.error('[Team] Không tạo được phòng:', e);
      if (gen !== this.gen) return;
      showToast({ message: duelErrorText(e, 'Không tạo được phòng.'), type: 'error', duration: 7000 });
      if (btn) btn.disabled = false;
    }
  }

  waitAsHost(roomId) {
    const gen = this.enterScreen();
    this.myRoomId = roomId;
    this.container.innerHTML = waitingHtml(
      'Đang chờ người kia vào phòng…',
      'Nhắn người kia vào <strong>Kiểm Tra → Mưa Từ → Chơi Chung 2 Người</strong> rồi bấm <strong>Vào Chơi</strong>.',
      'wrDuelCancel', 'Huỷ Phòng');
    this.container.querySelector('#wrDuelCancel').addEventListener('click', () => {
      this.clearWatchers();                       // dừng ngay, không để lượt chơi kịp bắt đầu
      this.show();                                // show() → abandonRooms() huỷ phòng
    });

    const beat = setInterval(() => heartbeatRoom(roomId), HEARTBEAT_MS);
    this.timers.add(beat);

    let starting = false;
    let playing = false;
    this.unsubs.push(watchRoom(roomId, async (room) => {
      if (gen !== this.gen || playing) return;
      if (room.status === 'cancelled' || room.status === 'finished') {
        this.myRoomId = null;
        showToast({ message: 'Phòng này đã đóng.', type: 'warning', duration: 5000 });
        this.show();
        return;
      }
      if (room.status === 'playing' && room.startedAt?.toMillis) {
        playing = true;
        this.myRoomId = null;
        await this.playWhenSynced(room, gen);
        return;
      }
      if (starting || room.status !== 'waiting' || !room.guestUid) return;
      if (auth.currentUser?.uid !== room.hostUid) { this.renderAccountChanged(); return; }
      starting = true;
      // chủ phòng đang ở app khác → báo để quay lại kịp (chỉ gửi khi tab ẩn và đã bật Thông Báo)
      notifySystem({
        title: 'Có người vào phòng Mưa Từ rồi!',
        body: `${room.guestName || 'Bạn chơi'} vào phòng rồi nè, ghé chơi một ván cho vui nha!`,
        tag: `duel-join-${roomId}`
      });
      try {
        await startRoom(roomId);
      } catch (e) {
        starting = false;
        if (gen !== this.gen) return;
        // khách vừa rời trước khi kịp bắt đầu → cứ chờ tiếp người khác
        console.error('[Team] Không bắt đầu được lượt chơi:', e);
        showToast({ message: duelErrorText(e, 'Không bắt đầu được lượt chơi.'), type: 'error', duration: 8000 });
      }
    }, (e) => console.error('[Team] Mất theo dõi phòng:', e)));
  }

  // ---------------------------------------------------------------- khách
  async join(roomId) {
    const gen = this.enterScreen();
    this.container.innerHTML = waitingHtml('Đang vào phòng…', '', 'wrDuelLeave', 'Rời Phòng');
    this.container.querySelector('#wrDuelLeave').addEventListener('click', () => this.show());
    try {
      await joinRoom(roomId);
    } catch (e) {
      console.error('[Team] Không vào được phòng:', e);
      if (gen !== this.gen) return;
      showToast({ message: e.message === 'Phòng không còn trống' ? 'Phòng đã có người vào hoặc đã bị huỷ.' : duelErrorText(e, 'Không vào được phòng.'), type: 'warning', duration: 7000 });
      this.show();
      return;
    }
    if (gen !== this.gen) { leaveRoom(roomId); return; }      // đã rời màn trong lúc vào
    this.joinedRoomId = roomId;
    const title = this.container.querySelector('.wr-lobby-title');
    if (title) title.textContent = 'Đã vào phòng — chờ bắt đầu…';

    // chủ phòng đã đóng tab / treo máy → không chờ mãi
    const timeout = setTimeout(() => {
      if (gen !== this.gen) return;
      showToast({ message: 'Chủ phòng không phản hồi. Hãy thử phòng khác.', type: 'warning', duration: 6000 });
      this.show();
    }, GUEST_WAIT_MS);
    this.timers.add(timeout);

    let playing = false;
    this.unsubs.push(watchRoom(roomId, async (room) => {
      if (gen !== this.gen || playing) return;
      if (room.status === 'cancelled') {
        this.joinedRoomId = null;
        showToast({ message: 'Chủ phòng đã huỷ phòng.', type: 'warning' });
        this.show();
        return;
      }
      if (room.guestUid !== auth.currentUser?.uid && room.status === 'waiting') {
        this.joinedRoomId = null;
        showToast({ message: 'Bạn không còn trong phòng này.', type: 'warning' });
        this.show();
        return;
      }
      if (room.status === 'playing' && room.startedAt?.toMillis) {
        playing = true;
        this.joinedRoomId = null;
        clearTimeout(timeout);
        await this.playWhenSynced(room, gen);
      }
    }, (e) => console.error('[Team] Mất theo dõi phòng:', e)));
  }

  // ---------------------------------------------------------------- vào lượt chơi
  /** Đo lệch giờ với server (trong lúc đếm ngược) rồi mới dựng lượt chơi */
  async playWhenSynced(room, gen) {
    let offset = 0;
    try {
      offset = await Promise.race([
        measureClockOffset(room.id),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), OFFSET_TIMEOUT_MS))
      ]);
    } catch (e) {
      console.warn('[Team] Không đo được lệch giờ, dùng giờ máy:', e?.message);
    }
    if (gen !== this.gen) return;
    this.play(room, offset);
  }

  play(room, offset) {
    const gen = this.enterScreen();
    const me = currentPlayer();
    if (!me || (me.uid !== room.hostUid && me.uid !== room.guestUid)) { this.renderAccountChanged(); return; }
    this.engine = new DuelRainEngine(this.container, {
      allWords: this.allWords,
      onComplete: this.onComplete,
      onExit: () => this.show(),
      onRematch: (wordIds) => this.create(wordIds),
      onJoinRoom: (id) => this.join(id)
    });
    this.engine.onReconfigure = () => this.onReconfigure?.();
    try {
      this.engine.startDuel(room, offset);
    } catch (e) {
      console.error('[Team] Lỗi khi vào lượt chơi:', e);
      if (gen !== this.gen) return;
      showToast({ message: `Không hiển thị được lượt chơi (lỗi: ${String(e?.message || e).slice(0, 80)}).`, type: 'error', duration: 8000 });
      this.show();
    }
  }
}
