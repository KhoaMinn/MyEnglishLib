// ==========================================================================
// MYENGLISHLIB - MƯA TỪ (WORD RAIN) ENGINE
// Nghĩa tiếng Việt rơi xuống, người chơi gõ từ tiếng Anh trước khi chạm đáy.
// Mỗi lượt 2 phút, không có tim: lỡ từ chỉ mất combo. Các ô rơi cùng tốc độ,
// xuất hiện đều nhịp nên luôn cách đều nhau. Điểm cao nhất lên bảng xếp hạng.
// ==========================================================================

import { storage } from '../core/storage.js';
import { auth } from '../core/firebase.js';
import { authManager } from '../core/auth.js';
import { audioPlayer } from '../shared/audio.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { ICONS } from '../utils/icons.js';
import { normalizeAnswer, longestTypablePrefix, acceptedAnswers, promptOf, fillHint, hintWord, wordPoints, MAX_COMBO_MULTIPLIER, SPEEDS, speedById } from './word-rain-rules.js';
import { submitGameScore, fetchTopScores, fetchRankInfo, getLocalBest, fetchMyBest } from '../core/game-scores.js';
import { sfx } from '../shared/sfx.js';
import { launchConfetti, celebrate as launchCelebration } from '../components/confetti.js';
import { burstAt } from '../components/particles.js';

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
    this.running = false;
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.timers.forEach(t => clearTimeout(t));
    this.timers.clear();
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
              <button type="button" class="wr-icon-btn" id="wrPauseBtn" title="Tạm dừng" aria-label="Tạm dừng">${ICONS.pause(16)}</button>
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
    this.overlay = this.container.querySelector('#wrOverlay');
    this.input = this.container.querySelector('#wrInput');
    this.updateHud();
    this.renderSpeedBtn();

    this.input.addEventListener('input', (e) => this.onType(e));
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

  // Điểm trên HUD đếm dần lên giá trị mới và nảy nhẹ
  animateScore() {
    const el = this.container.querySelector('#wrScore');
    if (!el) return;
    const from = Number(el.textContent) || 0;
    const to = this.score;
    const t0 = performance.now();
    cancelAnimationFrame(this._scoreRaf);
    const step = (now) => {
      const k = Math.min((now - t0) / 450, 1);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) this._scoreRaf = requestAnimationFrame(step);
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
    this.input.disabled = false;
    this.input.focus();
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(ts => this.loop(ts));
  }

  pause() {
    this.paused = true;
    this.stopLoop();
    this.input.disabled = true;
    this.showOverlay(`
      <div class="wr-overlay-title">Tạm dừng</div>
      <button type="button" class="btn-3d-primary" id="wrResumeBtn">Chơi Tiếp</button>
    `);
    this.overlay.querySelector('#wrResumeBtn').addEventListener('click', () => this.resume());
  }

  resume() {
    if (!this.running) return;
    this.paused = false;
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

  laneCount() { return this.area.clientWidth < 520 ? 2 : 3; }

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

    const areaW = this.area.clientWidth;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    // Chia làn đều theo chiều ngang
    const lanes = this.laneCount();
    const lane = pickLane(lanes);
    const laneCenter = (areaW / lanes) * (lane + 0.5);
    const bestX = Math.min(Math.max(10, laneCenter - w / 2), Math.max(10, areaW - w - 10));

    const answers = new Set([...acceptedAnswers(item.word), ...(this.promptIndex.get(prompt) || [])]);
    const tile = {
      id: this.nextId++, item, prompt, answers, el, w, h,
      x: bestX, y: -h,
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

    this.container.innerHTML = `
      <div class="wr-result">
        <div class="wr-result-card">
          <div class="wr-result-head">
            ${this.mistakeBank ? '' : `<p class="wr-result-label">${this.practice ? 'Ôn Lại Từ Bị Lỡ' : 'Kết Thúc Lượt Chơi'}</p>`}
            <div class="wr-result-score">${this.score}</div>
            <p class="wr-result-unit">điểm</p>
            <div class="wr-result-badge" id="wrBestBadge" hidden></div>
          </div>
          <p class="wr-result-stats">
            <span><strong>${this.hits}</strong>từ đúng</span>
            <span><strong>x${this.bestCombo}</strong>combo</span>
            <span><strong>${accuracy}%</strong>chính xác</span>
            <span><strong>${uniqueMissed.length}</strong>bị lỡ</span>
          </p>

          ${(this.mistakeBank || this.practice) ? '' : `
          <div class="wr-rank-panel" id="wrRankPanel">
            <div class="wr-rank-title">Bảng Xếp Hạng Mưa Từ</div>
            ${!this.practice && !this.ranked
              ? '<p class="wr-rank-unranked">Lượt này không tính xếp hạng: chỉ tính khi chọn <strong>Tất cả 10 chặng</strong> và trạng thái <strong>Tất cả</strong>.</p>'
              : ''}
            <div class="wr-rank-body" id="wrRankBody">
              <div class="wr-rank-loading"><span></span><span></span><span></span></div>
            </div>
          </div>`}

          ${uniqueMissed.length ? `
            <div class="wr-missed">
              <div class="wr-missed-head">
                <span>Từ bị lỡ (${uniqueMissed.length})</span>
                <span class="wr-missed-tag">${this.mistakeBank ? 'vẫn trong Sổ từ sai' : 'đã lưu vào Sổ từ sai'}</span>
              </div>
              <div class="wr-missed-list">
                ${uniqueMissed.map(w => `
                  <div class="wr-missed-item">
                    <strong>${escapeHtml(w.word)}</strong>
                    <span>${escapeHtml(promptOf(w))}</span>
                  </div>`).join('')}
              </div>
            </div>` : ''}

          <div class="wr-result-actions">
            <button type="button" class="btn-3d-primary" id="wrPlayAgain">Chơi Lại</button>
            ${uniqueMissed.length ? `<button type="button" class="btn-3d-secondary" id="wrRetryMissed">Ôn ${uniqueMissed.length} Từ Bị Lỡ</button>` : ''}
            <button type="button" class="btn-3d-secondary" id="wrReconfig">${escapeHtml(this.backLabel)}</button>
          </div>
        </div>
      </div>
    `;

    this.container.querySelector('#wrPlayAgain').addEventListener('click', () => {
      if (this.onRestart) this.onRestart();
      else this.start(this.roundWords || this.sourceWords, { ranked: this.rankedRound });
    });
    this.container.querySelector('#wrRetryMissed')?.addEventListener('click', () => this.start(uniqueMissed, { practice: true }));
    this.container.querySelector('#wrReconfig').addEventListener('click', () => this.onReconfigure?.());

    if (this.onComplete) this.onComplete({ score: this.score, hits: this.hits, total });
    // Nhạc hiện kết quả; nếu lượt này phá kỷ lục thì để dành cho kèn chiến thắng
    const likelyNewBest = this.ranked && this.score > 0 && this.score > prevBest;
    if (!this.practice && !likelyNewBest) this.playSfx('result');
    if (this.practice) {
      launchConfetti(this.container.querySelector('.wr-result-card'));
      return;
    }
    await this.loadRanking(prevBest);
  }

  async loadRanking(prevBest) {
    const body = this.container.querySelector('#wrRankBody');
    const badge = this.container.querySelector('#wrBestBadge');
    const score = this.ranked ? this.score : 0;   // lượt không xếp hạng không lưu điểm
    const stats = { score, wordsHit: this.hits, bestCombo: this.bestCombo };

    let best = Math.max(prevBest, score);
    try {
      if (score > 0) best = (await submitGameScore(WORD_RAIN_GAME_ID, stats)).best;
    } catch (e) {
      console.warn('[WordRain] Không lưu được điểm:', e);
    }
    const isNewBest = score > 0 && score > prevBest && score >= best;
    if (badge && (this.ranked || best > 0)) {
      badge.hidden = false;
      badge.className = `wr-result-badge ${isNewBest ? 'is-new' : ''}`;
      badge.textContent = isNewBest ? 'Kỷ lục mới!' : `Kỷ lục của bạn: ${best}`;
    }
    if (isNewBest && !this._celebratedResult) {
      this._celebratedResult = true;
      launchCelebration();   // kỷ lục mới: pháo giấy hai góc
      this.playSfx('fanfare');
    }

    if (!body || !this.container.contains(body)) return;
    try {
      const [top, rankInfo] = await Promise.all([
        fetchTopScores(WORD_RAIN_GAME_ID, 10),
        auth.currentUser ? fetchRankInfo(WORD_RAIN_GAME_ID, best) : Promise.resolve(null)
      ]);
      if (!this.container.contains(body)) return;
      body.innerHTML = this.rankHtml(top, rankInfo, best);
      this.bindLogin(body, prevBest);
    } catch (e) {
      console.warn('[WordRain] Không tải được bảng xếp hạng:', e);
      body.innerHTML = '<p class="wr-rank-note">Chưa tải được bảng xếp hạng. Kiểm tra kết nối mạng rồi thử lại sau.</p>'
        + (auth.currentUser ? '' : this.loginPrompt());
      this.bindLogin(body, prevBest);
    }
  }

  bindLogin(body, prevBest) {
    body.querySelector('#wrLoginBtn')?.addEventListener('click', async () => {
      try {
        await authManager.signInWithGoogle();
      } catch (e) { /* authManager tự báo lỗi */ }
      if (auth.currentUser) {
        body.innerHTML = '<div class="wr-rank-loading"><span></span><span></span><span></span></div>';
        this.loadRanking(prevBest);
      }
    });
  }

  rankHtml(top, rankInfo, best) {
    const me = auth.currentUser;
    const medal = (i) => (i < 3 ? `<span class="wr-medal wr-medal-${i + 1}">${i + 1}</span>` : `<span class="wr-rank-no">${i + 1}</span>`);
    const avatar = (u) => {
      const url = sanitizeUrl(u.photoURL);
      const initial = escapeHtml((u.displayName || '?').trim().charAt(0).toUpperCase());
      return url
        ? `<img class="wr-avatar" src="${escapeHtml(url)}" alt="" referrerpolicy="no-referrer">`
        : `<span class="wr-avatar wr-avatar-fallback">${initial}</span>`;
    };
    const row = (u, i, isMe) => `
      <li class="wr-rank-row ${isMe ? 'is-me' : ''} ${i === 0 ? 'is-champion' : ''}">
        ${medal(i)}
        ${avatar(u)}
        <span class="wr-rank-name">${escapeHtml(u.displayName || 'Học viên')}${isMe ? ' <em>(bạn)</em>' : ''}</span>
        <span class="wr-rank-score">${Number(u.score) || 0}</span>
      </li>`;

    if (!top.length) {
      return `<p class="wr-rank-note">Chưa có ai trên bảng. ${me ? 'Hãy chơi để trở thành người đầu tiên!' : ''}</p>${me ? '' : this.loginPrompt()}`;
    }

    const inTop = me && top.some(u => u.uid === me.uid);
    let html = `
      <ol class="wr-rank-list">${top.map((u, i) => row(u, i, me && u.uid === me.uid)).join('')}</ol>`;

    if (me && !inTop && rankInfo && best > 0) {
      html += `<ol class="wr-rank-list wr-rank-self">${row({ displayName: me.displayName, photoURL: me.photoURL, score: best }, rankInfo.rank - 1, true)}</ol>`;
    }
    if (!me) html += this.loginPrompt();
    return html;
  }

  loginPrompt() {
    return `
      <div class="wr-login-prompt">
        <span>Đăng nhập để lưu điểm và có tên trên bảng xếp hạng.</span>
        <button type="button" class="btn-3d-primary" id="wrLoginBtn">Đăng Nhập</button>
      </div>`;
  }
}
