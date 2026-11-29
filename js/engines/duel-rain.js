// ==========================================================================
// MYENGLISHLIB - MƯA TỪ: CHƠI CHUNG 2 NGƯỜI (một đội, chung một màn mưa)
//
// Hai người cùng thấy một màn mưa: cùng seed + cùng giờ bắt đầu (giờ server) nên mỗi
// máy tự tính ra cùng thẻ, cùng làn, cùng lúc — không cần gửi vị trí thẻ.
// Hai người hợp sức: ai gõ đúng cũng phá được thẻ. Mỗi lần phá ghi duels/{room}/claims/{k}
// (chỉ tạo được một lần) nên một thẻ chỉ tính một lần.
// Điểm, combo và danh sách lỡ của đội tính TẤT ĐỊNH bằng teamTally() từ chuỗi lượt phá
// → hai máy luôn ra cùng một kết quả, không phụ thuộc thứ tự nhận hay ai gõ Enter sai.
// "Đang gõ" (presence): thẻ mỗi người đang giữ + chữ đang gõ; thẻ đồng đội đang giữ bị khoá.
// Kế thừa WordRainEngine để dùng lại toàn bộ hình ảnh, âm thanh, gợi ý, vạch đáy.
// ==========================================================================

import { WordRainEngine } from './word-rain.js';
import {
  wordPoints, speedById, duelTile, duelLanes, promptOf, normalizeAnswer,
  teamTally, mateHoldsTile, duelTileDeadline,
  DUEL_SECONDS, DUEL_FALL_SECONDS, DUEL_SPAWN_MS, DUEL_COUNTDOWN_MS, DUEL_TILE_COUNT
} from './word-rain-rules.js';
import { claimTile, watchClaims, finishRoom, watchWaitingRooms, setPresence, watchPresence } from '../core/duel.js';
import { auth } from '../core/firebase.js';
import { storage } from '../core/storage.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { ICONS } from '../utils/icons.js';
import { celebrate as launchCelebration } from '../components/confetti.js';

const TILE_SHADOW = 3;
const RESULT_DELAY_MS = 2500;      // chờ lượt phá thẻ cuối cùng đồng bộ xong rồi mới chốt điểm
const TEAM_BEST_PREFIX = 'myenglishlib_team_best_';
const PRESENCE_THROTTLE_MS = 250;  // gửi chữ đang gõ tối đa ~4 lần/giây (đổi thẻ thì gửi ngay)
const PRESENCE_BEAT_MS = 3000;     // nhịp "còn sống" trong lượt chơi
const MATE_GONE_MS = 9000;         // quá lâu không thấy nhịp của đồng đội → coi như đã rời

function avatarHtml(name, photo, cls = '') {
  const url = sanitizeUrl(photo);
  const initial = escapeHtml((name || '?').trim().charAt(0).toUpperCase());
  return url
    ? `<img class="wr-avatar ${cls}" src="${escapeHtml(url)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="wr-avatar wr-avatar-fallback ${cls}">${initial}</span>`;
}

const firstName = (name) => String(name || 'Học viên').trim().split(/\s+/).slice(-1)[0];

/** Kỷ lục đội lưu trên máy, theo cặp hai người (không phụ thuộc ai là chủ phòng) */
function teamBestKey(uidA, uidB) {
  return TEAM_BEST_PREFIX + [uidA, uidB].sort().join('_');
}
function readTeamBest(key) {
  try { return parseInt(localStorage.getItem(key), 10) || 0; } catch (e) { return 0; }
}
function writeTeamBest(key, score) {
  try { localStorage.setItem(key, String(score)); } catch (e) {}
}

export class DuelRainEngine extends WordRainEngine {
  /**
   * @param {HTMLElement} container
   * @param {{ allWords: Array, onExit?: Function, onRematch?: (wordIds:number[]) => void, onJoinRoom?: Function }} options
   *   onExit: về phòng chờ; onRematch: (chủ phòng) tạo phòng chơi lại; onJoinRoom(roomId): vào phòng đồng đội mời
   */
  constructor(container, options = {}) {
    super(container, options);
    this.onExit = options.onExit || null;
    this.onRematch = options.onRematch || null;
    this.onJoinRoom = options.onJoinRoom || null;
    this.wordById = new Map(this.allWords.map(w => [w.id, w]));
    this.unsubs = [];
    // Chơi chung không tạm dừng được: rời tab thì mưa vẫn rơi như bên người kia
    document.removeEventListener('visibilitychange', this._onVisibility);
  }

  /** Bắt đầu lượt. `room` phải có startedAt (giờ server); `offset` = giờServer − giờMáy. */
  startDuel(room, offset) {
    this.stopLoop();
    const uid = auth.currentUser?.uid;
    this.room = room;
    this.offset = offset || 0;
    this.isHost = room.hostUid === uid;
    this.meInfo = this.isHost
      ? { uid, name: room.hostName, photo: room.hostPhoto }
      : { uid, name: room.guestName, photo: room.guestPhoto };
    this.mate = this.isHost
      ? { uid: room.guestUid, name: room.guestName, photo: room.guestPhoto }
      : { uid: room.hostUid, name: room.hostName, photo: room.hostPhoto };

    // trạng thái chung của engine gốc — this.score/this.combo là của ĐỘI (lấy từ teamTally)
    this.practice = false;
    this.ranked = false;
    this.remaining = null;
    this.speedCfg = speedById('normal');
    this.tiles = [];
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.hits = 0;
    this.missed = [];
    this.elapsed = 0;
    this.timeLeft = DUEL_SECONDS;
    this.running = false;
    this.paused = false;
    this.invalidTyping = false;
    this.resultShown = false;

    // kỷ lục đội (thanh tiến tới kỷ lục của engine gốc)
    this.teamKey = teamBestKey(this.meInfo.uid, this.mate.uid);
    this.recordToBeat = readTeamBest(this.teamKey);
    this.recordBroken = false;

    // trạng thái lượt chơi
    this.claims = new Map();                // k → { uid } đã được server xác nhận
    this.tally = this.computeTally();
    this.nextK = 0;
    this.lanesByCount = {};
    this.startedAtMs = room.startedAt.toMillis();
    this.startLocal = this.startedAtMs + DUEL_COUNTDOWN_MS - this.offset;
    this.endLocal = this.startLocal + DUEL_SECONDS * 1000;
    // lượt phá trước mốc này (giờ server) là chuyện đã xảy ra — vào lại giữa lượt thì chỉ
    // cộng vào điểm đội, không phát hiệu ứng và không ghi lại vào tiến độ học
    this.joinedAtServerMs = Date.now() + this.offset;
    this.rejoined = this.matchMs() > 0;

    // "đang gõ"
    this.mateLock = { k: -1, typed: '', lockAtMs: 0 };
    this.mateSeenAt = Date.now();
    this.mateGone = false;
    this.myLock = { k: -1, lockAtMs: 0 };
    this.lockSeq = 0;
    this.beat = 0;
    this.presenceSent = { k: -1, typed: '' };
    clearTimeout(this.presenceTimer);
    this.presenceTimer = null;

    this.renderShell();
    this.decorateShell();
    this.updateTeamHud();
    this.updateRecord();
    this.unsubs.push(watchClaims(room.id, c => this.onClaim(c),
      e => console.warn('[Team] Mất kết nối lượt phá thẻ:', e)));
    this.unsubs.push(watchPresence(room.id, (who, p) => this.onPresence(who, p),
      e => console.warn('[Team] Mất kết nối "đang gõ":', e)));
    const beat = setInterval(() => this.heartbeat(), PRESENCE_BEAT_MS);
    this.unsubs.push(() => clearInterval(beat));
    this.runCountdown();
  }

  destroy() {
    clearTimeout(this.presenceTimer);
    // rời giữa lượt → thôi giữ thẻ để đồng đội gõ được
    if (this.running && this.room) setPresence(this.room.id, { k: -1, typed: '' });
    super.destroy();
    this.unsubs.forEach(u => { try { u(); } catch (e) {} });
    this.unsubs = [];
  }

  /** Giờ trận (ms kể từ lúc mưa bắt đầu) theo đồng hồ đã chỉnh lệch với server */
  matchMs() { return Date.now() - this.startLocal; }

  wordOfK(k) {
    return this.wordById.get(duelTile(k, this.room.wordIds).wordId)?.word || null;
  }

  computeTally(elapsedMs = this.running ? this.matchMs() : 0) {
    return teamTally({ claims: this.claims, uids: [this.meInfo.uid, this.mate.uid], wordOf: k => this.wordOfK(k), elapsedMs });
  }

  /** Cập nhật điểm/combo đội từ teamTally; trả về điểm tăng thêm (để hiệu ứng) */
  applyTally(elapsedMs) {
    const prev = this.score;
    this.tally = this.computeTally(elapsedMs);
    this.score = this.tally.score;
    this.combo = this.tally.combo;
    this.bestCombo = this.tally.bestCombo;
    this.hits = this.tally.perUser[this.meInfo.uid]?.words || 0;
    if (this.score !== prev) this.animateScore();
    this.updateRecord();
    this.updateTeamHud();
    return this.score - prev;
  }

  // ---------------------------------------------------------------- giao diện
  decorateShell() {
    this.container.querySelector('#wrSpeedBtn')?.remove();
    this.container.querySelector('#wrPauseBtn')?.remove();
    this.container.querySelector('.wr-hud-left').innerHTML = `
      <span class="wr-team-avatars">
        ${avatarHtml(this.meInfo.name, this.meInfo.photo)}
        ${avatarHtml(this.mate.name, this.mate.photo)}
      </span>
      <span class="wr-score"><span class="wr-score-label">Điểm đội:</span> <strong id="wrScore">0</strong></span>`;
    const hud = this.container.querySelector('.wr-hud');
    hud.insertAdjacentHTML('afterend', `
      <div class="wr-record" id="wrRecord">
        <div class="wr-record-track"><div class="wr-record-fill" id="wrRecordFill"></div></div>
        <span class="wr-record-label" id="wrRecordLabel"></span>
      </div>
      <div class="wr-team-split" id="wrTeamSplit"></div>`);
  }

  /** Góp của từng người + số thẻ đội để lỡ (dòng nhỏ dưới thanh kỷ lục) */
  updateTeamHud() {
    const box = this.container.querySelector('#wrTeamSplit');
    if (!box || !this.tally) return;
    const t = this.tally.perUser;
    box.innerHTML = `
      <span class="wr-split-me">${escapeHtml(firstName(this.meInfo.name))} (bạn): ${t[this.meInfo.uid]?.words || 0} từ</span>
      <span class="wr-split-mate">${escapeHtml(firstName(this.mate.name))}${this.mateGone ? ' (đã rời)' : ''}: ${t[this.mate.uid]?.words || 0} từ</span>
      <span class="wr-split-miss">Lỡ: ${this.tally.missed.length}</span>`;
  }

  // Kỷ lục đội: thanh chuyển vàng + nảy, mốc combo chỉ có tiếng (không che khung chơi)
  celebrate() {
    if (this.recordToBeat > 0 && !this.recordBroken && this.score > this.recordToBeat) {
      this.recordBroken = true;
      const bar = this.container.querySelector('#wrRecord');
      bar?.classList.remove('is-celebrate');
      void bar?.offsetWidth;
      bar?.classList.add('is-celebrate');
      this.later(() => this.playSfx('fanfare'), 120);
      return;
    }
    if (this.combo > 0 && this.combo % 5 === 0) this.playSfx('milestone', this.combo);
  }

  // ---------------------------------------------------------------- nhịp lượt chơi
  runCountdown() {
    const tick = () => {
      if (!this.container.contains(this.overlay)) return;
      const left = this.startLocal - Date.now();
      if (left <= 0) {
        this.hideOverlay();
        this.begin();
        return;
      }
      const n = Math.ceil(left / 1000);
      if (n !== this._cdShown) {
        this._cdShown = n;
        this.showOverlay(`
          <div class="wr-countdown">${n}</div>
          <p class="wr-overlay-sub">${escapeHtml(firstName(this.meInfo.name))} và ${escapeHtml(firstName(this.mate.name))} cùng chơi</p>`);
        this.playSfx('tick', n <= 1);
      }
      this.later(tick, 80);
    };
    tick();
  }

  loop() {
    if (!this.running) return;
    const now = Date.now();
    const elapsedMs = now - this.startLocal;
    this.elapsed = elapsedMs / 1000;
    this.timeLeft = Math.max(0, (this.endLocal - now) / 1000);
    if (now >= this.endLocal) {
      this.updateHud();
      this.finish('Hết giờ!');
      return;
    }

    // thẻ ra đúng giờ đã định — giống hệt bên máy người kia
    while (this.nextK < DUEL_TILE_COUNT && this.nextK * DUEL_SPAWN_MS <= elapsedMs) {
      this.spawnDuelTile(this.nextK, elapsedMs);
      this.nextK++;
    }

    const floorY = this.floorY();
    const v = floorY / DUEL_FALL_SECONDS;
    let lostAny = false;
    for (const t of [...this.tiles]) {
      // vị trí tính thẳng từ thời gian trận (không cộng dồn) nên không lệch giữa hai máy;
      // chạm vạch thì đứng lại chờ thêm một chút (lượt phá của đồng đội có thể đang trên đường về)
      t.y = Math.min(v * ((elapsedMs - t.spawnMs) / 1000) - t.h, floorY - t.h - TILE_SHADOW);
      t.el.style.transform = `translate(${t.x}px, ${t.y}px)`;
      const bottom = t.y + t.h + TILE_SHADOW;
      if (!t.danger && bottom > floorY - 60) {
        t.danger = true;
        t.el.classList.add('is-danger');
      }
      if (!t.pending && elapsedMs >= duelTileDeadline(t.k)) {
        this.playMissEffects(t);
        lostAny = true;
      }
    }
    if (lostAny) this.applyTally(elapsedMs);

    // đồng đội im quá lâu (đóng tab / mất mạng) → nhả thẻ họ giữ, báo "đã rời"
    if (!this.mateGone && now - this.mateSeenAt > MATE_GONE_MS) {
      this.mateGone = true;
      this.mateLock = { k: -1, typed: '', lockAtMs: 0 };
      this.markTargets();
      this.updateTeamHud();
    }

    if (Math.ceil(this.timeLeft) !== this._lastSec) {
      this._lastSec = Math.ceil(this.timeLeft);
      this.updateHud();
      if (this._lastSec <= 10 && this._lastSec > 0) this.playSfx('tick', this._lastSec <= 3);
    }
    this.rafId = requestAnimationFrame(() => this.loop());
  }

  spawnDuelTile(k, elapsedMs) {
    if (this.claims.has(k)) return;                 // đã có người phá (vd. vào lại giữa lượt)
    if (elapsedMs >= duelTileDeadline(k)) return;   // vào lại giữa lượt: thẻ này đã rơi hết từ trước
    const { wordId, spawnMs } = duelTile(k, this.room.wordIds);
    const item = this.wordById.get(wordId);
    if (!item) return;
    const lanes = this.laneCount();
    this.lanesByCount[lanes] ||= duelLanes(this.room.seed, DUEL_TILE_COUNT, lanes);
    this.createTile(item, () => this.lanesByCount[lanes][k], { k, spawnMs });
  }

  // Enter sai khi chơi chung: báo sai nhưng KHÔNG tự đặt combo đội về 0 (combo tính từ chuỗi lượt phá)
  onEnter() {
    if (!this.running) return;
    const n = normalizeAnswer(this.input.value);
    if (!n) return;
    const matches = this.matchingTiles(n);
    if (matches.length) {
      this.answerTile(matches[0]);
      return;
    }
    this.shakeInput();
    this.playSfx('wrong');
    this.input.select();
  }

  // ---------------------------------------------------------------- khoá thẻ / đang gõ
  mateHolds(t) {
    if (this.mateGone || t.k == null) return false;
    return mateHoldsTile(t.k, this.myLock, this.mateLock, this.isHost);
  }

  typableTiles() {
    return super.typableTiles().filter(t => !this.mateHolds(t));
  }

  markTargets() {
    super.markTargets();
    if (!this.tiles || !this.room) return;
    const mateTyped = normalizeAnswer(this.mateLock.typed);
    this.tiles.forEach(t => {
      const held = this.mateHolds(t) && !t.pending;
      t.el.classList.toggle('is-mate-typing', held);
      if (held) {
        if (!t.mateTag) {
          t.mateTag = document.createElement('span');
          t.mateTag.className = 'wr-mate-tag';
          t.mateTag.textContent = `${firstName(this.mate.name)} đang gõ`;
          t.el.appendChild(t.mateTag);
        }
        // chữ đồng đội đang gõ hiện thẳng vào gợi ý "_ _ _" của thẻ
        const matches = mateTyped && [...t.answers].some(a => a.startsWith(mateTyped));
        this.renderHint(t, matches ? mateTyped : '');
      }
    });
    // thẻ mình đang giữ = thẻ thấp nhất khớp chữ đang gõ (trong các thẻ còn gõ được)
    const n = normalizeAnswer(this.input?.value);
    const mine = n
      ? this.typableTiles().filter(t => [...t.answers].some(a => a.startsWith(n))).sort((a, b) => b.y - a.y)[0]
      : null;
    this.publishPresence(mine ? mine.k : -1, this.input?.value || '');
  }

  /** Gửi "đang gõ": đổi thẻ thì gửi ngay (kèm lockAt mới), chỉ đổi chữ thì gom lại tối đa ~4 lần/giây */
  publishPresence(k, typed) {
    if (!this.room || !this.running) return;
    if (k !== this.presenceSent.k) {
      clearTimeout(this.presenceTimer);
      this.presenceTimer = null;
      this.lockSeq++;
      // mốc giữ tạm = giờ server ước tính (không phải "vô cực") để hai bên phân xử giống nhau
      this.myLock = { k, lockAtMs: Date.now() + this.offset };
      this.presenceSent = { k, typed };
      setPresence(this.room.id, { k, typed, newLock: k >= 0, seq: this.lockSeq });
      return;
    }
    if (typed === this.presenceSent.typed || this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      if (!this.running) return;
      const latest = { k: this.presenceSent.k, typed: this.input?.value || '' };
      if (latest.typed === this.presenceSent.typed) return;
      this.presenceSent = latest;
      setPresence(this.room.id, latest);
    }, PRESENCE_THROTTLE_MS);
  }

  heartbeat() {
    if (!this.running || !this.room) return;
    this.beat++;
    setPresence(this.room.id, { k: this.presenceSent.k, typed: this.presenceSent.typed, beat: this.beat });
  }

  onPresence(uid, p) {
    if (uid === this.meInfo.uid) {
      // giờ server thật lúc mình bắt đầu giữ thẻ — chỉ nhận nếu đúng lần giữ hiện tại
      if (p.k === this.myLock.k && p.seq === this.lockSeq && p.lockAtMs) this.myLock.lockAtMs = p.lockAtMs;
    } else if (uid === this.mate.uid) {
      this.mateSeenAt = Date.now();
      if (this.mateGone) { this.mateGone = false; this.updateTeamHud(); }
      if (p.k === this.mateLock.k && p.typed === this.mateLock.typed && p.lockAtMs === this.mateLock.lockAtMs) return;
      this.mateLock = p;
    } else {
      return;
    }
    if (!this.running) return;
    const before = this.presenceSent.k;
    this.markTargets();
    // đồng đội vừa giữ thẻ mình đang gõ dở → báo, xoá chữ để mình chuyển sang thẻ khác
    const lost = this.tiles.find(t => t.k === before && this.mateHolds(t));
    const n = normalizeAnswer(this.input.value);
    if (lost && n && !this.typableTiles().some(t => [...t.answers].some(a => a.startsWith(n)))) {
      this.flashTag(lost, `${firstName(this.mate.name)} đang gõ thẻ này`);
      this.clearInput();
      this.markTargets();
      this.playSfx('taken');
    }
  }

  flashTag(t, text) {
    const tag = document.createElement('div');
    tag.className = 'wr-lock-tag';
    tag.textContent = text;
    tag.style.left = `${t.x + t.w / 2}px`;
    tag.style.top = `${t.y + t.h + 8}px`;
    this.area.appendChild(tag);
    this.later(() => tag.remove(), 1200);
  }

  // ---------------------------------------------------------------- phá thẻ
  answerTile(t) {
    if (t.pending) return;
    t.pending = true;
    t.el.classList.add('is-claiming');
    this.clearInput();
    this.markTargets();
    claimTile(this.room.id, t.k, wordPoints(t.item.word, 1, 1)).then(ok => {
      if (ok) return;                               // server nhận → onClaim lo phần hiệu ứng
      // đồng đội phá trước → onClaim hiện hiệu ứng của họ; hết giờ / lỗi mạng → thẻ rơi tiếp như thường
      t.pending = false;
      t.el.classList.remove('is-claiming');
    });
  }

  onClaim({ k, uid, atMs }) {
    if (this.claims.has(k)) return;
    this.claims.set(k, { uid });
    if (this.resultShown) { this.renderResultView(); return; }   // lượt phá tới muộn → cập nhật kết quả
    const t = this.tiles.find(x => x.k === k);
    if (atMs && atMs < this.joinedAtServerMs) {
      // phá từ trước khi mình (vào lại) lượt này → lặng lẽ bỏ thẻ, chỉ cập nhật điểm đội
      if (t) { this.tiles = this.tiles.filter(x => x !== t); t.el.remove(); }
      this.applyTally(this.running ? this.matchMs() : Infinity);
      if (this.recordToBeat > 0 && this.score > this.recordToBeat) this.recordBroken = true;
      this.dropDeadInput();
      return;
    }
    const gained = this.applyTally(this.running ? this.matchMs() : Infinity);
    const points = Math.max(gained, 0) || wordPoints(this.wordOfK(k) || '', this.combo || 1, 1);
    if (uid === this.meInfo.uid) {
      if (t) this.playHitEffects(t, points);
      storage.recordWordInteraction(duelTile(k, this.room.wordIds).wordId, 'correct', { type: 'word-rain-team' });
    } else {
      // đồng đội phá: thẻ màu đồng đội, điểm bay lên (vẫn cộng vào điểm đội), không đọc từ để khỏi chồng tiếng
      if (t) this.playHitEffects(t, points, { combo: this.combo, cls: 'is-taken', speak: false });
      this.playSfx('hit', this.combo);
      this.dropDeadInput();
    }
    this.celebrate();
  }

  // ---------------------------------------------------------------- kết thúc
  finish(title) {
    if (!this.running) return;
    clearTimeout(this.presenceTimer);
    setPresence(this.room.id, { k: -1, typed: '' });
    this.running = false;
    this.stopLoop();
    this.input.disabled = true;
    this.tiles.forEach(t => t.el.classList.add('is-frozen'));
    this.showOverlay(`<div class="wr-overlay-title">${escapeHtml(title)}</div>`);
    this.playSfx('end');
    this.later(() => this.renderResult(), RESULT_DELAY_MS);
  }

  /** Chốt lượt (một lần): lưu kỷ lục, Sổ từ sai, lịch sử; rồi vẽ màn kết quả */
  renderResult() {
    const topBar = this.container.closest('section')?.querySelector('.exercise-top-bar');
    if (topBar) topBar.style.display = 'none';

    const final = this.computeTally(Infinity);
    const mine = final.perUser[this.meInfo.uid];
    const mates = final.perUser[this.mate.uid];
    finishRoom(this.room.id, {
      hostScore: this.isHost ? mine.score : mates.score,
      guestScore: this.isHost ? mates.score : mine.score
    });

    this.prevBest = readTeamBest(this.teamKey);
    this.isNewBest = final.score > 0 && final.score > this.prevBest;
    if (this.isNewBest) writeTeamBest(this.teamKey, final.score);

    // từ cả đội để lỡ → Sổ từ sai (chỉ chốt ở cuối, không ghi nhầm thẻ đồng đội phá sát vạch)
    final.missed.forEach(k => storage.recordWordInteraction(duelTile(k, this.room.wordIds).wordId, 'wrong', { type: 'word-rain-team' }));
    const total = mine.words + final.missed.length;
    storage.incrementCompletedTests();
    try {
      storage.recordAttempt({
        type: 'word-rain-team',
        score: mine.words,
        total,
        percentage: total ? Math.round((mine.words / total) * 100) : 0
      });
    } catch (e) {}

    this.resultShown = true;
    this.renderResultView();
    if (this.isNewBest) {
      launchCelebration();   // kỷ lục đội mới: pháo giấy hai góc
      this.playSfx('fanfare');
    } else {
      this.playSfx('result');
    }
    if (this.onComplete) this.onComplete({ score: final.score });
    this.watchRematchInvite();
  }

  /** Vẽ (hoặc vẽ lại khi có lượt phá tới muộn) màn kết quả từ dữ liệu hiện có */
  renderResultView() {
    const final = this.computeTally(Infinity);
    const mine = final.perUser[this.meInfo.uid];
    const mates = final.perUser[this.mate.uid];
    if (final.score > this.prevBest && !this.isNewBest && final.score > 0) {
      this.isNewBest = true;
      writeTeamBest(this.teamKey, final.score);
    }
    const missedWords = [...new Set(final.missed.map(k => duelTile(k, this.room.wordIds).wordId))]
      .map(id => this.wordById.get(id)).filter(Boolean);
    const share = (t) => (final.score ? Math.round((t.score / final.score) * 100) : 0);
    const player = (info, t, isMe) => `
      <div class="wr-duel-player">
        ${avatarHtml(info.name, info.photo, 'is-lg')}
        <span class="wr-duel-name">${escapeHtml(info.name || 'Học viên')}${isMe ? ' <em>(bạn)</em>' : ''}</span>
        <strong class="wr-duel-score">${t.score}</strong>
        <span class="wr-duel-words">${t.words} từ · góp ${share(t)}%</span>
      </div>`;

    this.container.innerHTML = `
      <div class="wr-result">
        <div class="wr-result-card">
          <div class="wr-result-head">
            <p class="wr-result-label">Kết Thúc Lượt Chơi Chung</p>
            <div class="wr-result-score">${final.score}</div>
            <p class="wr-result-unit">điểm đội · ${final.words} từ · combo cao nhất x${final.bestCombo}</p>
            <div class="wr-result-badge ${this.isNewBest ? 'is-new' : ''}">${this.isNewBest ? 'Kỷ lục đội mới!' : `Kỷ lục đội: ${this.prevBest}`}</div>
          </div>
          <div class="wr-duel-board">
            ${player(this.meInfo, mine, true)}
            <span class="wr-duel-vs">+</span>
            ${player(this.mate, mates, false)}
          </div>
          <div class="wr-duel-invite" id="wrDuelInvite" hidden></div>
          ${missedWords.length ? `
            <div class="wr-missed">
              <div class="wr-missed-head">
                <span>Từ cả đội để lỡ (${missedWords.length})</span>
                <span class="wr-missed-tag">Đã lưu vào Sổ từ sai</span>
              </div>
              <div class="wr-missed-list">
                ${missedWords.map(w => `
                  <div class="wr-missed-item">
                    <strong>${escapeHtml(w.word)}</strong>
                    <span>${escapeHtml(promptOf(w))}</span>
                  </div>`).join('')}
              </div>
            </div>` : ''}
          <div class="wr-result-actions">
            <button type="button" class="btn-3d-primary" id="wrDuelRematch">Chơi Lại</button>
            <button type="button" class="btn-3d-secondary" id="wrDuelLobby">Về Phòng Chờ</button>
            <button type="button" class="btn-3d-secondary" id="wrReconfig">Thiết Lập Bài Mới</button>
          </div>
        </div>
      </div>`;

    this.container.querySelector('#wrDuelRematch').addEventListener('click', () => this.rematch());
    this.container.querySelector('#wrDuelLobby').addEventListener('click', () => this.onExit?.());
    this.container.querySelector('#wrReconfig').addEventListener('click', () => this.onReconfigure?.());
    this.renderInvite();
  }

  // ---------------------------------------------------------------- chơi lại
  // Chỉ chủ phòng cũ tạo phòng mới (cùng danh sách từ); khách bấm "Chơi Lại" thì tự vào khi
  // phòng xuất hiện → hai người cùng bấm cũng không thành hai phòng chờ nhau.
  rematch() {
    if (this.isHost) {
      this.onRematch?.(this.room.wordIds);
      return;
    }
    this.wantRematch = true;
    if (this.invite) { this.onJoinRoom?.(this.invite.id); return; }
    this.renderInvite();
  }

  watchRematchInvite() {
    this.unsubs.push(watchWaitingRooms(rooms => {
      // lời mời = phòng của đồng đội tạo SAU khi lượt này bắt đầu (so giờ server, không so giờ máy)
      this.invite = rooms.find(r => r.hostUid === this.mate.uid && r.createdAtMs > this.startedAtMs) || null;
      if (this.invite && this.wantRematch) { this.onJoinRoom?.(this.invite.id); return; }
      this.renderInvite();
    }));
  }

  renderInvite() {
    const box = this.container.querySelector('#wrDuelInvite');
    if (!box) return;
    if (this.invite) {
      box.hidden = false;
      box.innerHTML = `
        <span>${ICONS.users(18)} <strong>${escapeHtml(firstName(this.mate.name))}</strong> rủ bạn chơi tiếp!</span>
        <button type="button" class="btn-3d-primary" id="wrDuelAccept">Vào Chơi</button>`;
      box.querySelector('#wrDuelAccept').addEventListener('click', () => this.onJoinRoom?.(this.invite.id));
    } else if (this.wantRematch) {
      box.hidden = false;
      box.innerHTML = `<span>Đang chờ <strong>${escapeHtml(firstName(this.mate.name))}</strong> bấm "Chơi Lại" để mở phòng mới…</span>`;
    } else {
      box.hidden = true;
    }
  }
}
