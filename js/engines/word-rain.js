// ==========================================================================
// MYENGLISHLIB - MƯA TỪ (WORD RAIN) ENGINE
// Nghĩa tiếng Việt rơi xuống, người chơi gõ từ tiếng Anh trước khi chạm đáy.
// Mỗi lượt 2 phút, không có tim: lỡ từ chỉ mất combo. Các ô rơi cùng tốc độ,
// xuất hiện đều nhịp nên luôn cách đều nhau. Điểm cao nhất lên bảng xếp hạng.
// ==========================================================================

import { storage } from '../core/storage.js';
import { audioPlayer } from '../shared/audio.js';
import { escapeHtml } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { ICONS } from '../utils/icons.js';
import { normalizeAnswer, longestTypablePrefix, acceptedAnswers, promptOf, fillHint, hintWord, wordPoints, MAX_COMBO_MULTIPLIER, SPEEDS, speedById, laneCountFor, laneX, refitTile, keyboardAreaHeight } from './word-rain-rules.js';
import { submitGameScore, getLocalBest, fetchMyBest } from '../core/game-scores.js';
import { mountScoreBoard } from '../components/score-board.js';
import { renderGameResult, missedWordItem } from '../components/game-result.js';
import { sfx } from '../shared/sfx.js';
import { launchConfetti, celebrate as launchCelebration } from '../components/confetti.js';
import { burstAt, motionOff } from '../components/particles.js';
import { countValue } from '../core/motion/feedback.js';

export const WORD_RAIN_GAME_ID = 'wordRain';

const ROUND_SECONDS = 120;        // một lượt tính điểm
const TILES_IN_FLIGHT = 4;        // số ô cách đều nhau trên màn hình
const SPEED_KEY = 'myenglishlib_wordrain_speed';
const MISS_MS = 1400;
const TILE_SHADOW = 3;            // bóng 3D dưới ô (box-shadow 0 3px) — tính là một phần của ô khi chạm vạch             // ô chạm đáy: đứng lại, rung, hiện đáp án rồi mới mờ
const HIT_HOLD_MS = 380;          // ô gõ đúng đứng lại khoe đủ chữ trước khi nổ
const HIT_TOTAL_MS = 900;
const COMBO_MILESTONE = 5;        // mỗi 5 từ đúng liên tiếp có tiếng nhạc khen (không hiện banner để khỏi che ô)

export class WordRainEngine {
  constructor(container, options = {}) {
    this.container = container;
    this.onComplete = options.onComplete || null;
    this.onReconfigure = null;
    this.allWords = options.allWords || [];
    // Ôn Sổ từ sai: luôn chơi kiểu ôn (gõ đúng mỗi từ một lần), không tính là bài kiểm tra,
    // không ghi điểm bảng xếp hạng. onRestart / backLabel do trang Sổ từ sai cấp.
    this.mistakeBank = !!options.mistakeBank;
    this.onRestart = options.onRestart || null;
    this.backLabel = options.backLabel || 'Thiết Lập Bài Mới';
    this.signIn = options.signIn || null;   // nút Đăng Nhập trên bảng xếp hạng (trang truyền vào, engine không import auth)
    this.speedCfg = speedById(this.readPref(SPEED_KEY));
    this.rafId = null;
    this.timers = new Set();
    this._onVisibility = () => { if (document.hidden && this.running && !this.paused) this.pause(); };
    document.addEventListener('visibilitychange', this._onVisibility);
    this.buildPromptIndex();
  }

  readPref(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  // Nhiều từ có cùng nghĩa hiển thị (vd. "phải") → chấp nhận tất cả
  buildPromptIndex() {
    this.promptIndex = new Map();
    this.allWords.forEach(w => {
      const key = promptOf(w);
      if (!this.promptIndex.has(key)) this.promptIndex.set(key, new Set());
      acceptedAnswers(w.word).forEach(a => this.promptIndex.get(key).add(a));
    });
  }

  // ---------------------------------------------------------------- lifecycle
  /**
   * @param {Array} words  từ của lượt chơi
   * @param {{practice?: boolean, ranked?: boolean}} opts
   *   practice: ôn từ lỡ (không giới hạn giờ); ranked: lượt được ghi lên bảng xếp hạng
   *   (chỉ khi chơi toàn bộ 880 từ, để mọi người cùng một độ khó)
   */
  start(words, { practice = false, ranked = false } = {}) {
    this.stopLoop();
    this.sourceWords = words;
    if (this.mistakeBank) { practice = true; ranked = false; }
    this.practice = practice;
    this.ranked = ranked && !practice;
    // Lượt chính (không phải ôn từ lỡ): nhớ bộ từ + có xếp hạng hay không cho nút "Chơi Lại".
    // Ôn từ lỡ xong bấm Chơi Lại phải quay về đúng bộ từ của lượt chính, không chơi bộ từ lỡ
    // ít ỏi mà vẫn được tính xếp hạng.
    if (!practice) {
      this.rankedRound = ranked;
      this.roundWords = words;
    }
    this.pool = shuffle(words.filter(w => acceptedAnswers(w.word).length > 0));
    this.poolIndex = 0;
    // Ôn từ lỡ: không giới hạn giờ, xong khi gõ đúng mỗi từ một lần
    this.remaining = practice ? new Set(this.pool.map(w => w.id)) : null;
    this.timeLeft = ROUND_SECONDS;
    this.lastLane = -1;
    this.tiles = [];
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.hits = 0;
    this.missed = [];
    this.elapsed = 0;
    this.spawnIn = 0;
    this.nextId = 1;
    this.running = false;
    this.paused = false;
    // Kỷ lục để vượt (chỉ lượt tính xếp hạng): lấy ngay bản trên máy, đồng bộ bản trên mây sau
    this.recordToBeat = this.ranked ? getLocalBest(WORD_RAIN_GAME_ID) : 0;
    this.recordBroken = false;
    this.renderShell();
    this.updateRecord();
    if (this.ranked) {
      fetchMyBest(WORD_RAIN_GAME_ID).then(best => {
        if (best > this.recordToBeat && !this.recordBroken) {
          this.recordToBeat = best;
          this.updateRecord();
        }
      });
    }
    this.countdown();
  }

  destroy() {
    this.stopLoop();
    this.unwatchResize();
    this.running = false;
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.timers.forEach(t => clearTimeout(t));
    this.timers.clear();
    this.scoreBoard?.destroy();
    this.scoreBoard = null;
    this.result?.destroy();
    this.result = null;
  }

  later(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
  }

  stopLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  // ---------------------------------------------------------------- UI shell
  renderShell() {
    this.unwatchResize();   // gỡ theo dõi khung + bàn phím của lượt trước (Chơi Lại, chơi chung)
    const topBar = this.container.closest('section')?.querySelector('.exercise-top-bar');
    if (topBar) topBar.style.display = '';

    this.container.innerHTML = `
      <div class="wr-wrapper">
        <div class="wr-board">
          <div class="wr-hud">
            <div class="wr-hud-left">
              <span class="wr-score"><span class="wr-score-label">Điểm</span> <strong id="wrScore">0</strong></span>
              <span class="wr-combo" id="wrCombo" hidden></span>
              ${this.ranked ? '<span class="wr-record" id="wrRecord"></span>' : ''}
            </div>
            <div class="wr-hud-right">
              <span class="wr-timer" id="wrTimer">${ICONS.clock(16)}<span id="wrTimerText"></span></span>
              <button type="button" class="wr-speed-btn" id="wrSpeedBtn" title="Đổi tốc độ rơi"></button>
              <button type="button" class="wr-icon-btn" id="wrPauseBtn" title="Tạm dừng" aria-label="Tạm dừng" disabled>${ICONS.pause(16)}</button>
            </div>
          </div>
          <div class="wr-timebar" id="wrTimeBar" aria-hidden="true"><i></i></div>
          <div class="wr-area" id="wrArea">
            <div class="wr-floor"></div>
            <div class="wr-overlay" id="wrOverlay"></div>
          </div>
          <div class="wr-input-row">
            <input type="text" class="wr-input" id="wrInput" placeholder="Gõ từ tiếng Anh..." autocomplete="off"
                   autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gõ từ tiếng Anh" disabled>
          </div>
        </div>
      </div>
    `;

    this.area = this.container.querySelector('#wrArea');
    this.floorEl = this.area.querySelector('.wr-floor');
    this.watchResize();
    this.overlay = this.container.querySelector('#wrOverlay');
    this.input = this.container.querySelector('#wrInput');
    this.updateHud();
    this.renderSpeedBtn();

    this.input.addEventListener('input', (e) => this.onType(e));
    this.input.addEventListener('focus', () => this.fitKeyboard());
    this.input.addEventListener('blur', () => {
      // bấm nút tốc độ thì ô gõ được focus lại ngay: chờ một nhịp rồi mới trả khung về cỡ thường
      this.later(() => { if (document.activeElement !== this.input) this.unfitKeyboard(); }, 150);
    });
    this.input.addEventListener('keydown', (e) => {
      // Không có Enter: gõ đủ chữ là thẻ tự phá
      if (e.key === 'Enter') e.preventDefault();
      else if (e.key === 'Escape') { e.preventDefault(); this.input.value = ''; this.onType(); }
    });
    this.container.querySelector('#wrPauseBtn').addEventListener('click', () => {
      if (!this.running) return;
      this.paused ? this.resume() : this.pause();
    });
    this.container.querySelector('#wrSpeedBtn').addEventListener('click', () => this.cycleSpeed());
  }

  // Khung mưa đổi cỡ giữa trận (xoay máy, kéo cửa sổ): đặt lại thẻ theo làn, nếu không thẻ
  // nằm ngoài khung hẹp vẫn rơi, chạm đáy và bị tính lỡ. Chơi chung dùng chung đường này.
  watchResize() {
    this.unwatchResize();
    this._floorY = this.floorY();
    if (typeof ResizeObserver !== 'function') return;
    this._resizeObs = new ResizeObserver(() => this.refitTiles());
    this._resizeObs.observe(this.area);
  }

  unwatchResize() {
    this._resizeObs?.disconnect();
    this._resizeObs = null;
    this.unfitKeyboard();
  }

  // ---------------------------------------------------------------- bàn phím ảo (điện thoại)
  // Bàn phím mở thì vùng nhìn thấy (visualViewport) thấp đi: co khung mưa (--wr-area-h) để HUD,
  // khung mưa và ô gõ cùng nằm gọn trong đó. Chỉ khi ô gõ đang focus, màn ≤768px và trình duyệt
  // có visualViewport; blur / hết lượt / vẽ lại thì gỡ. Máy tính: không làm gì.
  fitKeyboard() {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv || !window.matchMedia?.('(max-width: 768px)').matches) return;
    if (!this._kbFit) {
      this._kbFit = {
        vv,
        maxH: this.area.offsetHeight,                     // cỡ mặc định (52vh), khung không cao hơn
        onResize: () => this.applyKeyboardFit(true),
        onScroll: () => this.applyKeyboardFit(false)
      };
      vv.addEventListener('resize', this._kbFit.onResize);
      vv.addEventListener('scroll', this._kbFit.onScroll);
    }
    this.applyKeyboardFit(true);
  }

  unfitKeyboard() {
    const kb = this._kbFit;
    if (!kb) return;
    this._kbFit = null;
    kb.vv.removeEventListener('resize', kb.onResize);
    kb.vv.removeEventListener('scroll', kb.onScroll);
    if (this.area?.isConnected) {
      this.area.style.removeProperty('--wr-area-h');
      this.refitTiles();
    }
  }

  /** Đo lại và đặt chiều cao khung mưa; scroll = true thì cuộn khung chơi vào vùng nhìn thấy nếu bị che */
  applyKeyboardFit(scroll) {
    const kb = this._kbFit;
    if (!kb) return;
    // Chơi chung không gọi finish() của lớp gốc: ô gõ bị khoá / mất focus / bị gỡ thì tự thôi
    if (!this.input?.isConnected || this.input.disabled || document.activeElement !== this.input ||
        !window.matchMedia?.('(max-width: 768px)').matches) {
      this.unfitKeyboard();
      return;
    }
    const board = this.area.closest('.wr-board') || this.area;
    const vvTop = kb.vv.offsetTop;
    const vvBottom = vvTop + kb.vv.height;
    const header = document.querySelector('.mochi-header');
    const topCover = header && /sticky|fixed/.test(getComputedStyle(header).position) ? header.offsetHeight : 0;
    const nav = document.querySelector('.header-nav-mobile-bottom');
    const navRect = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect() : null;
    const bottomCover = navRect ? Math.min(navRect.height, Math.max(0, vvBottom - navRect.top)) : 0;
    const gap = 8;
    const setH = (h) => {
      if (h >= kb.maxH) this.area.style.removeProperty('--wr-area-h');
      else this.area.style.setProperty('--wr-area-h', `${h}px`);
      // Đặt lại thẻ ngay (không chờ ResizeObserver): vòng lặp có thể chạy trước và tính nhầm thẻ chạm vạch mới
      this.refitTiles();
    };
    let h = keyboardAreaHeight({
      viewportH: kb.vv.height,
      topCover,
      bottomCover,
      chromeH: board.offsetHeight - this.area.offsetHeight,
      gap,
      maxH: kb.maxH
    });
    setH(h);
    if (scroll) {
      const r = board.getBoundingClientRect();
      if (r.top < vvTop + topCover || r.bottom > vvBottom - bottomCover) {
        window.scrollBy(0, r.top - (vvTop + topCover) - gap);
      }
    }
    // Trang không cuộn được tới đó (trang ngắn) → co thêm phần còn tràn để ô gõ vẫn nằm trong vùng nhìn thấy
    const overflow = Math.ceil(board.getBoundingClientRect().bottom - (vvBottom - bottomCover - gap));
    if (overflow > 0 && h > 220) {
      h = Math.max(220, h - overflow);
      setH(h);
    }
  }

  refitTiles() {
    if (!this.area?.isConnected) return;
    const areaW = this.area.clientWidth;
    const floorY = this.floorY();
    const prevFloorY = this._floorY;
    this._floorY = floorY;
    for (const t of this.tiles) {
      const fit = refitTile(t, { areaW, w: t.el.offsetWidth, h: t.el.offsetHeight, floorY, prevFloorY });
      t.w = t.el.offsetWidth;
      t.h = t.el.offsetHeight;
      Object.assign(t, fit);
      t.el.style.translate = `${t.x}px ${t.y}px`;
      t.danger = t.y + t.h + TILE_SHADOW > floorY - 60;   // vạch đáy dời chỗ: tính lại trạng thái sắp chạm
      t.el.classList.toggle('is-danger', t.danger);
    }
  }

  /** Nút tạm dừng: chỉ bấm được khi mưa đang chạy (không trong đếm ngược); đang dừng thì hiện ▶ */
  setPauseBtn({ enabled, paused = false }) {
    const btn = this.container.querySelector('#wrPauseBtn');
    if (!btn) return;
    btn.disabled = !enabled;
    const label = paused ? 'Chơi tiếp' : 'Tạm dừng';
    btn.innerHTML = paused ? ICONS.play(16) : ICONS.pause(16);
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  // Chậm → Vừa → Nhanh → Chậm…; đổi giữa trận thì mọi ô cùng đổi tốc độ nên vẫn cách đều
  cycleSpeed() {
    const i = SPEEDS.findIndex(s => s.id === this.speedCfg.id);
    this.speedCfg = SPEEDS[(i + 1) % SPEEDS.length];
    try { localStorage.setItem(SPEED_KEY, this.speedCfg.id); } catch (e) {}
    this.spawnIn = Math.min(this.spawnIn, this.spawnMs());
    this.renderSpeedBtn();
    this.input?.focus();
  }

  renderSpeedBtn() {
    const btn = this.container.querySelector('#wrSpeedBtn');
    if (!btn) return;
    const pts = this.speedCfg.points === 1 ? '' : ` · điểm x${this.speedCfg.points}`;
    btn.innerHTML = `${ICONS.gauge(16)}<span>${this.speedCfg.label}</span>` +
      (this.speedCfg.points === 1 ? '' : `<small>x${this.speedCfg.points}</small>`);
    btn.dataset.speed = this.speedCfg.id;
    btn.setAttribute('aria-label', `Tốc độ rơi: ${this.speedCfg.label}${pts}. Bấm để đổi`);
    btn.title = `Tốc độ rơi: ${this.speedCfg.label}${pts} · bấm để đổi`;
  }

  // Đồng hồ (ôn từ lỡ: số từ còn lại) + thanh thời gian mỏng dọc mép trên khung mưa + chip combo
  updateHud() {
    const text = this.container.querySelector('#wrTimerText');
    const tm = this.container.querySelector('#wrTimer');
    const bar = this.container.querySelector('#wrTimeBar');
    let left = 1;
    let ending = false;
    if (this.practice) {
      if (text) text.textContent = `Còn ${this.remaining.size} từ`;
      left = this.pool.length ? this.remaining.size / this.pool.length : 0;
    } else {
      const sec = Math.max(0, Math.ceil(this.timeLeft));
      if (text) text.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      left = this.timeLeft / ROUND_SECONDS;
      ending = sec <= 10;
    }
    tm?.classList.toggle('is-ending', ending);
    if (bar) {
      bar.classList.toggle('is-ending', ending);
      bar.style.setProperty('--left', String(Math.max(0, Math.min(1, left))));
    }
    this.updateCombo();
  }

  /** Chip "Combo xN" cạnh điểm, hiện từ chuỗi 2 */
  updateCombo() {
    const chip = this.container.querySelector('#wrCombo');
    if (!chip) return;
    const show = this.combo >= 2;
    const label = show ? `Combo x${Math.min(this.combo, MAX_COMBO_MULTIPLIER)}` : '';
    if (show && chip.textContent !== label && !chip.hidden) {
      chip.classList.remove('is-bump');
      void chip.offsetWidth;
      chip.classList.add('is-bump');
    }
    chip.hidden = !show;
    chip.textContent = label;
  }

  // Dòng "còn N tới kỷ lục" cạnh điểm (chỉ lượt tính xếp hạng)
  updateRecord() {
    const wrap = this.container.querySelector('#wrRecord');
    if (!wrap) return;
    const record = this.recordToBeat;
    wrap.classList.toggle('is-broken', this.recordBroken);
    if (record <= 0) {
      wrap.textContent = 'Lượt đầu lập kỷ lục';
    } else if (this.recordBroken) {
      wrap.textContent = 'Kỷ lục mới!';
    } else {
      wrap.innerHTML = `còn <strong>${record - this.score}</strong> tới kỷ lục`;
    }
  }

  /** Âm hiệu ứng — sfx tự im khi tắt "Âm Hiệu Ứng" trong menu tài khoản */
  playSfx(name, ...args) {
    sfx[name](...args);
  }

  // Điểm trên HUD đếm dần lên giá trị mới và nảy nhẹ (tắt "Chuyển Động Mượt" thì hiện ngay)
  animateScore() {
    const el = this.container.querySelector('#wrScore');
    if (!el) return;
    const from = Number(el.textContent) || 0;
    const to = this.score;
    cancelAnimationFrame(this._scoreRaf);
    if (motionOff()) {
      el.textContent = String(to);
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      el.textContent = String(countValue(from, to, now - t0, 450));
      if (now - t0 < 450) this._scoreRaf = requestAnimationFrame(step);
    };
    this._scoreRaf = requestAnimationFrame(step);
    const wrap = el.closest('.wr-score');
    wrap.classList.remove('is-bump');
    void wrap.offsetWidth;
    wrap.classList.add('is-bump');
  }

  showOverlay(html) {
    this.overlay.innerHTML = html;
    this.overlay.classList.add('is-visible');
  }

  hideOverlay() {
    this.overlay.classList.remove('is-visible');
    this.overlay.innerHTML = '';
  }

  countdown() {
    let n = 3;
    const tick = () => {
      if (n === 0) {
        this.hideOverlay();
        this.begin();
        return;
      }
      this.showOverlay(`<div class="wr-countdown">${n}</div><p class="wr-overlay-sub">Chuẩn bị gõ nhé!</p>`);
      n--;
      this.later(tick, 700);
    };
    tick();
  }

  begin() {
    this.running = true;
    this.setPauseBtn({ enabled: true });
    this.input.disabled = false;
    this.input.focus();
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(ts => this.loop(ts));
  }

  // Tạm dừng thì giấu thẻ (đồng hồ đứng yên, không cho dừng để nghĩ đáp án lượt tính điểm)
  pause() {
    this.paused = true;
    this.stopLoop();
    this.input.disabled = true;
    this.unfitKeyboard();
    this.area.classList.add('is-paused');
    this.setPauseBtn({ enabled: true, paused: true });
    this.showOverlay(`
      <div class="wr-overlay-title">Tạm dừng</div>
      <button type="button" class="btn-3d-primary" id="wrResumeBtn">Chơi Tiếp</button>
    `);
    this.overlay.querySelector('#wrResumeBtn').addEventListener('click', () => this.resume());
  }

  resume() {
    if (!this.running) return;
    this.paused = false;
    this.area.classList.remove('is-paused');
    this.setPauseBtn({ enabled: true });
    this.hideOverlay();
    this.input.disabled = false;
    this.input.focus();
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(ts => this.loop(ts));
  }

  // ---------------------------------------------------------------- game loop
  // Mép trên của vạch đáy (đúng chỗ đường kẻ hiển thị); đáy ô — tính cả bóng 3D — chạm vào là lỡ
  floorY() { return this.floorEl ? this.floorEl.offsetTop : this.area.clientHeight - 32; }
  speed() { return this.floorY() / this.speedCfg.fall; }   // px/giây, mọi ô như nhau
  spawnMs() { return (this.speedCfg.fall / TILES_IN_FLIGHT) * 1000; }

  loop(ts) {
    if (!this.running || this.paused) return;
    const dt = Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;
    this.elapsed += dt;

    if (!this.practice) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.updateHud();
        this.finish('Hết giờ!');
        return;
      }
    }

    // Ra ô đều nhịp; màn hình trống thì ra ngay để không phải chờ
    this.spawnIn -= dt * 1000;
    if (this.spawnIn <= 0 || this.tiles.length === 0) {
      if (this.spawnTile()) this.spawnIn = this.spawnMs();
    }

    const floorY = this.floorY();
    const v = this.speed();
    for (const t of [...this.tiles]) {
      t.y += v * dt;
      t.el.style.translate = `${t.x}px ${t.y}px`;   // thuộc tính translate (không phải transform): scale của hoạt ảnh không kéo lệch vị trí
      const bottom = t.y + t.h + TILE_SHADOW;
      if (!t.danger && bottom > floorY - 60) {
        t.danger = true;
        t.el.classList.add('is-danger');
      }
      if (bottom >= floorY) this.missTile(t);
    }

    if (Math.ceil(this.timeLeft) !== this._lastSec) {
      this._lastSec = Math.ceil(this.timeLeft);
      this.updateHud();
      if (!this.practice && this._lastSec <= 10 && this._lastSec > 0) {
        this.playSfx('tick', this._lastSec <= 3);
        const tm = this.container.querySelector('#wrTimer');
        tm?.classList.remove('is-tick');
        void tm?.offsetWidth;
        tm?.classList.add('is-tick');
      }
    }
    this.rafId = requestAnimationFrame(next => this.loop(next));
  }

  nextWord() {
    if (this.pool.length === 0) return null;
    const onScreen = new Set(this.tiles.map(t => t.prompt));
    for (let i = 0; i < this.pool.length; i++) {
      if (this.poolIndex >= this.pool.length) {
        this.pool = shuffle(this.pool);
        this.poolIndex = 0;
      }
      const w = this.pool[this.poolIndex++];
      if (this.remaining && !this.remaining.has(w.id)) continue;
      if (!onScreen.has(promptOf(w))) return w;
    }
    return null;
  }

  spawnTile() {
    const item = this.nextWord();
    if (!item) return false;
    this.createTile(item, (lanes) => {
      // ô mới không rơi cùng làn với ô ngay trước
      let lane = Math.floor(Math.random() * lanes);
      if (lane === this.lastLane) lane = (lane + 1 + Math.floor(Math.random() * (lanes - 1))) % lanes;
      this.lastLane = lane;
      return lane;
    });
    return true;
  }

  laneCount() { return laneCountFor(this.area.clientWidth); }

  /**
   * Tạo thẻ cho `item` ở làn do `pickLane(lanes)` chọn. Chế độ đấu dùng lại hàm này với
   * làn tất định. `extra` được gộp vào object thẻ (vd. số thứ tự k của trận đấu).
   */
  createTile(item, pickLane, extra = {}) {
    const prompt = promptOf(item);
    const el = document.createElement('div');
    el.className = 'wr-tile';
    el.innerHTML = `<span class="wr-tile-text"></span><span class="wr-tile-hint"></span>`;
    el.querySelector('.wr-tile-text').textContent = prompt;
    // Điền gợi ý trước khi đo: chiều cao/rộng phải gồm cả dòng "_ _ _" thì mới tính đúng lúc chạm vạch
    const hint0 = fillHint(item.word, '');
    el.querySelector('.wr-tile-hint').textContent = hint0.done + hint0.rest;
    this.area.appendChild(el);

    const w = el.offsetWidth;
    const h = el.offsetHeight;
    // Chia làn đều theo chiều ngang; nhớ làn để đặt lại khi khung đổi cỡ (refitTiles)
    const lanes = this.laneCount();
    const lane = pickLane(lanes);

    const answers = new Set([...acceptedAnswers(item.word), ...(this.promptIndex.get(prompt) || [])]);
    const tile = {
      id: this.nextId++, item, prompt, answers, el, w, h,
      lane, lanes, x: laneX(this.area.clientWidth, lanes, lane, w), y: -h,
      danger: false,
      ...extra
    };
    el.style.translate = `${tile.x}px ${tile.y}px`;
    this.renderHint(tile, '');
    this.tiles.push(tile);
    this.markTargets();
    return tile;
  }

  removeTile(t, cls, ms = 450) {
    this.tiles = this.tiles.filter(x => x !== t);
    t.el.classList.add(cls);
    this.later(() => t.el.remove(), ms);
  }

  // Hạt quanh ô vừa phá (x, y tính trong khung chơi). Màn hẹp thì bỏ để không che ô khác.
  burst(x, y) {
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches) return;
    const r = this.area.getBoundingClientRect();
    burstAt(r.left + x, r.top + y, { count: 12, distance: 60, colors: ['--accent-yellow', '--primary-blue', '--accent-green'] });
  }

  // "+16" nảy lên, kèm dòng combo khi đang gõ liên tiếp
  scorePopup(x, y, points, combo, above = true, extraCls = '') {
    const f = document.createElement('div');
    f.className = `wr-score-pop ${above ? 'is-above' : ''} ${combo >= 3 ? 'is-hot' : ''} ${extraCls}`;
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    const pts = document.createElement('span');
    pts.className = 'wr-score-pop-points';
    pts.textContent = `+${points}`;
    f.appendChild(pts);
    if (combo >= 2) {
      const c = document.createElement('span');
      c.className = 'wr-score-pop-combo';
      c.textContent = `Combo x${Math.min(combo, MAX_COMBO_MULTIPLIER)}!`;
      f.appendChild(c);
    }
    this.area.appendChild(f);
    this.later(() => f.remove(), HIT_TOTAL_MS);   // mờ dần cùng lúc với ô vừa phá
  }

  // ---------------------------------------------------------------- input
  /** Thẻ người chơi còn gõ vào được. Chơi chung ghi đè để loại thẻ đồng đội đang giữ. */
  typableTiles() {
    return this.tiles.filter(t => !t.pending);
  }

  matchingTiles(n) {
    return this.typableTiles().filter(t => t.answers.has(n)).sort((a, b) => b.y - a.y);
  }

  /** Người chơi gõ đúng thẻ t. Chơi một mình: phá luôn. Chế độ đấu ghi đè để "giành" thẻ. */
  answerTile(t) {
    this.hitTile(t);
  }

  // Chữ đã gõ hiện thẳng vào gợi ý "_ _ _" của ô đang nhắm tới
  renderHint(t, typed) {
    const { done, rest } = fillHint(t.item.word, typed);
    const key = done + '|' + rest;
    if (t.hintKey === key) return;
    t.hintKey = key;
    t.el.querySelector('.wr-tile-hint').innerHTML =
      (done ? `<span class="wr-hint-done">${escapeHtml(done)}</span>` : '') + escapeHtml(rest);
  }

  revealWord(t) {
    this.renderHint(t, normalizeAnswer(hintWord(t.item.word)));
  }

  markTargets() {
    const n = normalizeAnswer(this.input?.value);
    const typable = new Set(this.typableTiles());
    this.tiles.forEach(t => {
      const hit = !!n && typable.has(t) && [...t.answers].some(a => a.startsWith(n));
      t.el.classList.toggle('is-target', hit);
      this.renderHint(t, hit ? n : '');
    });
  }

  /**
   * Mỗi lần gõ: ô gõ chỉ giữ phần chữ còn khớp đầu một thẻ (thẻ "eat", gõ "ear" → còn "ea"),
   * chữ sai bị bỏ kèm tiếng "bẹp" và viền đáy đỏ chớp (không rung ngang, không mất combo).
   * Gõ đủ đáp án của một thẻ là phá luôn (không cần Enter); trùng nhiều thẻ thì phá thẻ thấp nhất.
   */
  onType(e) {
    if (!this.running) return;
    if (e?.isComposing) return;                 // đang gõ bộ gõ (IME): đợi chữ hoàn tất
    const raw = this.input.value;
    const answers = this.typableTiles().flatMap(t => [...t.answers]);
    const kept = longestTypablePrefix(raw, answers);
    if (kept.length < raw.length) {
      this.input.value = kept;
      this.flashWrong();
      this.playSfx('wrong');
    } else {
      this.playSfx('key');
    }
    this.markTargets();
    const n = normalizeAnswer(this.input.value);
    if (!n) return;
    const matches = this.matchingTiles(n);
    if (matches.length) this.answerTile(matches[0]);
  }

  /** Chữ vừa gõ sai bị bỏ: viền đáy ô gõ chớp đỏ một nhịp (không rung lắc) */
  flashWrong() {
    this.input.classList.add('is-wrong');
    clearTimeout(this.wrongFlashTimer);
    this.wrongFlashTimer = setTimeout(() => this.input?.classList.remove('is-wrong'), 350);
  }

  hitTile(t) {
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const points = wordPoints(t.item.word, this.combo, this.speedCfg.points);
    this.score += points;
    this.hits++;
    this.clearInput();
    this.playHitEffects(t, points);
    this.celebrate();
    this.updateRecord();
    storage.recordWordInteraction(t.item.id, 'correct', { type: 'word-rain' });
    if (this.remaining) {
      this.remaining.delete(t.item.id);
      this.updateHud();
      if (this.remaining.size === 0) this.finish('Hoàn thành!');
    }
  }

  /** Thẻ đang gõ dở vừa mất (chạm đáy / bị giành) và chữ không khớp thẻ nào khác → xoá để gõ thẻ khác */
  dropDeadInput() {
    const typed = normalizeAnswer(this.input.value);
    if (typed && !this.typableTiles().some(o => [...o.answers].some(a => a.startsWith(typed)))) {
      this.clearInput();
      this.markTargets();
    }
  }

  clearInput() {
    this.input.value = '';
    this.input.classList.remove('is-wrong');
  }

  /** Hiệu ứng gõ đúng: thẻ xanh khoe chữ, điểm bay lên, pháo hoa, tiếng ting + đọc từ */
  playHitEffects(t, points, { combo = this.combo, cls = 'is-hit', speak = true } = {}) {
    // Ô đứng lại, hiện đủ chữ màu xanh, nảy lên rồi mới nổ tung
    t.el.classList.remove('is-target', 'is-danger', 'is-claiming');
    this.revealWord(t);
    this.removeTile(t, cls, HIT_TOTAL_MS);
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    // Điểm bay lên phía trên ô (ô sát mép trên thì hiện bên dưới) để không che chữ vừa gõ
    const above = t.y > 70;
    this.scorePopup(cx, above ? t.y - 6 : t.y + t.h + 6, points, combo, above, cls === 'is-hit' ? '' : 'is-mate');
    this.later(() => this.burst(cx, cy), HIT_HOLD_MS);
    this.markTargets();
    this.updateHud();
    if (cls === 'is-hit') {
      this.animateScore();
      this.playSfx('hit', combo);
    }
    if (speak) audioPlayer.speakAuto(hintWord(t.item.word), 1);
  }

  // Khen khi đạt mốc combo; phá kỷ lục giữa trận thì ưu tiên ăn mừng kỷ lục
  // Không hiện gì đè lên khung chơi: phá kỷ lục thì dòng kỷ lục cạnh điểm chuyển vàng + nảy, mốc combo chỉ có tiếng
  celebrate() {
    if (this.ranked && this.recordToBeat > 0 && !this.recordBroken && this.score > this.recordToBeat) {
      this.recordBroken = true;
      const bar = this.container.querySelector('#wrRecord');
      bar?.classList.remove('is-celebrate');
      void bar?.offsetWidth;
      bar?.classList.add('is-celebrate');
      this.later(() => this.playSfx('fanfare'), 120);
      return;
    }
    if (this.combo > 0 && this.combo % COMBO_MILESTONE === 0) {
      this.playSfx('milestone', this.combo);
    }
  }

  missTile(t) {
    // Chạm vạch là tính lỡ ngay: mất combo, ô hết nhận chữ, hiện đáp án để nhớ, lưu vào Sổ từ sai
    this.playMissEffects(t);
    this.combo = 0;
    this.missed.push(t.item);
    storage.recordWordInteraction(t.item.id, 'wrong', { type: 'word-rain' });
    this.updateHud();
  }

  /** Hiệu ứng lỡ thẻ: thẻ đỏ hiện đáp án, vạch đáy nháy, tiếng "bụp" (chơi chung dùng lại) */
  playMissEffects(t) {
    this.revealWord(t);
    t.el.classList.remove('is-target', 'is-danger');
    this.removeTile(t, 'is-missed', MISS_MS);
    this.dropDeadInput();
    this.floorEl?.classList.remove('is-hit');
    void this.floorEl?.offsetWidth;
    this.floorEl?.classList.add('is-hit');
    this.playSfx('miss');
  }

  // ---------------------------------------------------------------- end
  finish(title) {
    if (!this.running) return;
    this.running = false;
    this.stopLoop();
    this.input.disabled = true;
    this.unfitKeyboard();
    this.setPauseBtn({ enabled: false });
    this.tiles.forEach(t => t.el.classList.add('is-frozen'));
    this.showOverlay(`<div class="wr-overlay-title">${escapeHtml(title)}</div>`);
    this.playSfx(this.practice ? 'fanfare' : 'end');
    this.later(() => this.renderResult(), 1100);
  }

  async renderResult() {
    this._celebratedResult = false;
    const topBar = this.container.closest('section')?.querySelector('.exercise-top-bar');
    if (topBar) topBar.style.display = 'none';

    const total = this.hits + this.missed.length;
    // Ôn Sổ từ sai không tính là bài kiểm tra (không vào lịch sử làm bài / bảng xếp hạng chung)
    if (!this.mistakeBank) {
      storage.incrementCompletedTests();
      try {
        storage.recordAttempt({
          type: 'word-rain',
          score: this.hits,
          total,
          percentage: total ? Math.round((this.hits / total) * 100) : 0
        });
      } catch (e) {
        console.warn('[WordRain] Lỗi recordAttempt:', e);
      }
    }

    const prevBest = getLocalBest(WORD_RAIN_GAME_ID);
    const accuracy = total ? Math.round((this.hits / total) * 100) : 0;
    const uniqueMissed = [...new Map(this.missed.map(w => [w.id, w])).values()];

    // Màn kết quả dùng chung (js/components/game-result.js); ô riêng = bảng xếp hạng (chỉ lượt tính điểm)
    this.result?.destroy();
    this.unwatchResize();
    this.container.innerHTML = '<div class="wr-result"></div>';
    this.result = renderGameResult(this.container.firstElementChild, {
      label: this.mistakeBank ? '' : (this.practice ? 'Ôn Lại Từ Bị Lỡ' : 'Kết Thúc Lượt Chơi'),
      score: this.score,
      unit: 'điểm',
      record: !this.practice,
      stats: [
        { value: this.hits, label: 'từ đúng' },
        { value: `x${this.bestCombo}`, label: 'combo' },
        { value: `${accuracy}%`, label: 'chính xác' },
        { value: uniqueMissed.length, label: 'bị lỡ' }
      ],
      missed: uniqueMissed.length ? {
        title: `Từ bị lỡ (${uniqueMissed.length})`,
        note: this.mistakeBank ? 'vẫn trong Sổ từ sai' : 'đã lưu vào Sổ từ sai',
        items: uniqueMissed.map(missedWordItem)
      } : null,
      primary: {
        label: 'Chơi Lại',
        onClick: () => {
          if (this.onRestart) this.onRestart();
          else this.start(this.roundWords || this.sourceWords, { ranked: this.rankedRound });
        }
      },
      secondary: [
        uniqueMissed.length ? { label: `Ôn ${uniqueMissed.length} Từ Bị Lỡ`, onClick: () => this.start(uniqueMissed, { practice: true }) } : null,
        { label: this.backLabel, onClick: () => this.onReconfigure?.() }
      ]
    });

    if (this.onComplete) this.onComplete({ score: this.score, hits: this.hits, total });
    // Nhạc hiện kết quả; nếu lượt này phá kỷ lục thì để dành cho kèn chiến thắng
    const likelyNewBest = this.ranked && this.score > 0 && this.score > prevBest;
    if (!this.practice && !likelyNewBest) this.playSfx('result');
    if (this.practice) {
      launchConfetti(this.result.card);
      return;
    }
    this.scoreBoard?.destroy();
    this.scoreBoard = this.ranked ? mountScoreBoard(this.result.slot, {
      gameId: WORD_RAIN_GAME_ID,
      title: ['Mưa Từ'],
      stats: { score: this.score, wordsHit: this.hits, bestCombo: this.bestCombo },
      signIn: this.signIn
    }) : null;
    await this.saveScore(prevBest);
  }

  /** Lưu điểm (chỉ lượt tính xếp hạng), hiện huy hiệu kỷ lục, rồi để bảng dùng chung tải. */
  async saveScore(prevBest) {
    const score = this.ranked ? this.score : 0;   // lượt không xếp hạng không lưu điểm
    const stats = { score, wordsHit: this.hits, bestCombo: this.bestCombo };

    let best = Math.max(prevBest, score);
    try {
      if (score > 0) best = (await submitGameScore(WORD_RAIN_GAME_ID, stats)).best;
    } catch (e) {
      console.warn('[WordRain] Không lưu được điểm:', e);
    }
    const isNewBest = score > 0 && score > prevBest && score >= best;
    if (this.ranked || best > 0) this.result?.setRecord(isNewBest ? 'Kỷ lục mới!' : `Kỷ lục của bạn: ${best}`, isNewBest);
    if (isNewBest && !this._celebratedResult) {
      this._celebratedResult = true;
      launchCelebration();   // kỷ lục mới: pháo giấy hai góc
      this.playSfx('fanfare');
    }

    this.scoreBoard?.load(best);
  }
}
