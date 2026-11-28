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
import { normalizeAnswer, acceptedAnswers, promptOf, fillHint, hintWord, wordPoints, MAX_COMBO_MULTIPLIER, SPEEDS, speedById } from './word-rain-rules.js';
import { submitGameScore, fetchTopScores, fetchRankInfo, getLocalBest, fetchMyBest } from '../core/game-scores.js';
import { sfx } from '../shared/sfx.js';
import { launchConfetti } from '../components/confetti.js';

export const WORD_RAIN_GAME_ID = 'wordRain';

const ROUND_SECONDS = 120;        // một lượt tính điểm
const TILES_IN_FLIGHT = 4;        // số ô cách đều nhau trên màn hình
const SOUND_KEY = 'myenglishlib_wordrain_sound';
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
    this.soundOn = this.readSoundPref();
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

  readSoundPref() {
    try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch (e) { return true; }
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
    if (!practice) this.rankedRound = ranked;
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
    this.invalidTyping = false;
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
        <div class="wr-hud">
          <div class="wr-hud-left">
            <span class="wr-score"><span class="wr-score-label">Điểm:</span> <strong id="wrScore">0</strong></span>
          </div>
          <div class="wr-hud-right">
            <span class="wr-timer" id="wrTimer"></span>
            <button type="button" class="wr-speed-btn" id="wrSpeedBtn" title="Đổi tốc độ rơi"></button>
            <button type="button" class="wr-icon-btn" id="wrSoundBtn" title="Bật/tắt âm thanh"></button>
            <button type="button" class="wr-icon-btn" id="wrPauseBtn" title="Tạm dừng" aria-label="Tạm dừng">${ICONS.pause(18)}</button>
          </div>
        </div>
        ${this.ranked ? `
        <div class="wr-record" id="wrRecord">
          <div class="wr-record-track"><div class="wr-record-fill" id="wrRecordFill"></div></div>
          <span class="wr-record-label" id="wrRecordLabel"></span>
        </div>` : ''}
        <div class="wr-area" id="wrArea">
          <div class="wr-floor"><span>vạch đáy</span></div>
          <div class="wr-overlay" id="wrOverlay"></div>
        </div>
        <div class="wr-input-row">
          <input type="text" class="wr-input" id="wrInput" placeholder="Gõ từ tiếng Anh..." autocomplete="off"
                 autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gõ từ tiếng Anh" disabled>
        </div>
        <p class="wr-help">${this.practice
          ? 'Gõ đúng mỗi từ một lần là xong · Enter để xác nhận · Esc để xoá'
          : `Lượt chơi 2 phút · từ dài nhiều điểm hơn · gõ đúng liên tiếp tăng combo${this.ranked ? '' : ' · lượt này không tính xếp hạng'}`}</p>
      </div>
    `;

    this.area = this.container.querySelector('#wrArea');
    this.floorEl = this.area.querySelector('.wr-floor');
    this.overlay = this.container.querySelector('#wrOverlay');
    this.input = this.container.querySelector('#wrInput');
    this.updateHud();
    this.renderSoundBtn();
    this.renderSpeedBtn();

    this.input.addEventListener('input', () => this.onType());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.onEnter(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.input.value = ''; this.onType(); }
    });
    this.container.querySelector('#wrPauseBtn').addEventListener('click', () => {
      if (!this.running) return;
      this.paused ? this.resume() : this.pause();
    });
    this.container.querySelector('#wrSpeedBtn').addEventListener('click', () => this.cycleSpeed());
    this.container.querySelector('#wrSoundBtn').addEventListener('click', () => {
      this.soundOn = !this.soundOn;
      try { localStorage.setItem(SOUND_KEY, this.soundOn ? 'on' : 'off'); } catch (e) {}
      this.renderSoundBtn();
    });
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
    btn.textContent = this.speedCfg.label;
    btn.dataset.speed = this.speedCfg.id;
    btn.setAttribute('aria-label', `Tốc độ rơi: ${this.speedCfg.label}${pts}. Bấm để đổi`);
    btn.title = `Tốc độ rơi: ${this.speedCfg.label}${pts} · bấm để đổi`;
  }

  renderSoundBtn() {
    const btn = this.container.querySelector('#wrSoundBtn');
    if (!btn) return;
    btn.classList.toggle('is-off', !this.soundOn);
    btn.setAttribute('aria-label', this.soundOn ? 'Tắt âm thanh' : 'Bật âm thanh');
    btn.innerHTML = this.soundOn ? ICONS.speakerLoud(18) : ICONS.speakerOff(18);
  }

  updateHud() {
    const tm = this.container.querySelector('#wrTimer');
    if (tm) {
      if (this.practice) {
        tm.textContent = `Còn ${this.remaining.size} từ`;
      } else {
        const sec = Math.max(0, Math.ceil(this.timeLeft));
        tm.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
        tm.classList.toggle('is-ending', sec <= 10);
      }
    }
  }

  // Thanh "tiến tới kỷ lục" dưới HUD
  updateRecord() {
    const wrap = this.container.querySelector('#wrRecord');
    if (!wrap) return;
    const fill = wrap.querySelector('#wrRecordFill');
    const label = wrap.querySelector('#wrRecordLabel');
    const record = this.recordToBeat;
    wrap.classList.toggle('is-first', record <= 0);
    wrap.classList.toggle('is-broken', this.recordBroken);
    if (record <= 0) {
      label.textContent = 'Chưa có kỷ lục · lượt này sẽ là kỷ lục đầu tiên';
      fill.style.setProperty('--progress', '0');
    } else if (this.recordBroken) {
      label.textContent = `Kỷ lục mới: ${this.score}`;
      fill.style.setProperty('--progress', '1');
    } else {
      label.textContent = `Kỷ lục ${record} · còn ${record - this.score}`;
      fill.style.setProperty('--progress', String(Math.min(this.score / record, 1)));
    }
  }

  playSfx(name, ...args) {
    if (this.soundOn) sfx[name](...args);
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
      t.el.style.transform = `translate(${t.x}px, ${t.y}px)`;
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
    // Chia làn đều theo chiều ngang, ô mới không rơi cùng làn với ô ngay trước
    const lanes = areaW < 520 ? 2 : 3;
    let lane = Math.floor(Math.random() * lanes);
    if (lane === this.lastLane) lane = (lane + 1 + Math.floor(Math.random() * (lanes - 1))) % lanes;
    this.lastLane = lane;
    const laneCenter = (areaW / lanes) * (lane + 0.5);
    const bestX = Math.min(Math.max(10, laneCenter - w / 2), Math.max(10, areaW - w - 10));

    const answers = new Set([...acceptedAnswers(item.word), ...(this.promptIndex.get(prompt) || [])]);
    const tile = {
      id: this.nextId++, item, prompt, answers, el, w, h,
      x: bestX, y: -h,
      danger: false
    };
    el.style.transform = `translate(${tile.x}px, ${tile.y}px)`;
    this.renderHint(tile, '');
    this.tiles.push(tile);
    this.markTargets();
    return true;
  }

  removeTile(t, cls, ms = 450) {
    this.tiles = this.tiles.filter(x => x !== t);
    t.el.classList.add(cls);
    this.later(() => t.el.remove(), ms);
  }

  // Pháo hoa nhỏ quanh ô vừa phá
  burst(x, y) {
    const b = document.createElement('div');
    b.className = 'wr-burst';
    b.style.left = `${x}px`;
    b.style.top = `${y}px`;
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 46 + Math.random() * 26;
      const dot = document.createElement('span');
      dot.style.setProperty('--dx', `${Math.cos(a) * r}px`);
      dot.style.setProperty('--dy', `${Math.sin(a) * r}px`);
      b.appendChild(dot);
    }
    this.area.appendChild(b);
    this.later(() => b.remove(), 800);
  }

  // "+16" nảy lên, kèm dòng combo khi đang gõ liên tiếp
  scorePopup(x, y, points, combo, above = true) {
    const f = document.createElement('div');
    f.className = `wr-score-pop ${above ? 'is-above' : ''} ${combo >= 3 ? 'is-hot' : ''}`;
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
  matchingTiles(n) {
    return this.tiles.filter(t => t.answers.has(n)).sort((a, b) => b.y - a.y);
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
    this.tiles.forEach(t => {
      const hit = !!n && [...t.answers].some(a => a.startsWith(n));
      t.el.classList.toggle('is-target', hit);
      this.renderHint(t, hit ? n : '');
    });
  }

  onType() {
    if (!this.running) return;
    const n = normalizeAnswer(this.input.value);
    this.markTargets();
    const invalid = !!n && !this.tiles.some(t => [...t.answers].some(a => a.startsWith(n)));
    if (invalid && !this.invalidTyping) {
      // vừa gõ lệch khỏi mọi ô: rung + "bẹp" một lần, chưa mất combo (chỉ Enter sai mới mất)
      this.shakeInput();
      this.playSfx('wrong');
    } else {
      this.playSfx('key');
    }
    if (!invalid) {
      this.input.classList.remove('is-wrong');
    }
    this.invalidTyping = invalid;
    if (!n || invalid) return;
    const matches = this.matchingTiles(n);
    if (matches.length === 0) return;
    // Chỉ chờ Enter khi một ô KHÁC có đáp án dài hơn bắt đầu bằng chữ đang gõ (vd. "car" và "carpet").
    // Ô vừa khớp có cách viết dài hơn (vd. "catch" / "catch a bus") thì vẫn nhận luôn.
    const target = matches[0];
    const ambiguous = this.tiles.some(t => t !== target
      && [...t.answers].some(a => a.length > n.length && a.startsWith(n)));
    if (!ambiguous) this.hitTile(target);
  }

  onEnter() {
    if (!this.running) return;
    const n = normalizeAnswer(this.input.value);
    if (!n) return;
    const matches = this.matchingTiles(n);
    if (matches.length) {
      this.hitTile(matches[0]);
      return;
    }
    this.combo = 0;
    this.updateHud();
    this.shakeInput();
    this.playSfx('wrong');
    this.input.select();
  }

  shakeInput() {
    this.input.classList.remove('is-wrong');
    void this.input.offsetWidth;
    this.input.classList.add('is-wrong');
  }

  hitTile(t) {
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const points = wordPoints(t.item.word, this.combo, this.speedCfg.points);
    this.score += points;
    this.hits++;
    this.input.value = '';
    this.input.classList.remove('is-wrong');
    this.invalidTyping = false;
    // Ô đứng lại, hiện đủ chữ màu xanh, nảy lên rồi mới nổ tung
    t.el.classList.remove('is-target', 'is-danger');
    this.revealWord(t);
    this.removeTile(t, 'is-hit', HIT_TOTAL_MS);
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    // Điểm bay lên phía trên ô (ô sát mép trên thì hiện bên dưới) để không che chữ vừa gõ
    const above = t.y > 70;
    this.scorePopup(cx, above ? t.y - 6 : t.y + t.h + 6, points, this.combo, above);
    this.later(() => this.burst(cx, cy), HIT_HOLD_MS);
    this.markTargets();
    this.updateHud();
    this.animateScore();
    this.playSfx('hit', this.combo);
    this.celebrate();
    this.updateRecord();
    storage.recordWordInteraction(t.item.id, 'correct', { type: 'word-rain' });
    if (this.soundOn) audioPlayer.speak(hintWord(t.item.word), 1);
    if (this.remaining) {
      this.remaining.delete(t.item.id);
      this.updateHud();
      if (this.remaining.size === 0) this.finish('Hoàn thành!');
    }
  }

  // Khen khi đạt mốc combo; phá kỷ lục giữa trận thì ưu tiên ăn mừng kỷ lục
  // Không hiện gì đè lên khung chơi: phá kỷ lục thì thanh kỷ lục chuyển vàng + nảy, mốc combo chỉ có tiếng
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
      this.later(() => this.playSfx('milestone'), 120);
    }
  }

  missTile(t) {
    // Chạm vạch là tính lỡ ngay: mất combo, ô hết nhận chữ, hiện đáp án để nhớ, lưu vào Sổ từ sai
    this.revealWord(t);
    t.el.classList.remove('is-target', 'is-danger');
    this.removeTile(t, 'is-missed', MISS_MS);
    // Đang gõ dở đúng từ này (và không khớp ô nào khác) thì xoá luôn để gõ ô khác
    const typed = normalizeAnswer(this.input.value);
    if (typed && !this.tiles.some(o => [...o.answers].some(a => a.startsWith(typed)))) {
      this.input.value = '';
      this.input.classList.remove('is-wrong');
      this.invalidTyping = false;
      this.markTargets();
    }
    this.floorEl?.classList.remove('is-hit');
    void this.floorEl?.offsetWidth;
    this.floorEl?.classList.add('is-hit');
    this.combo = 0;
    this.playSfx('miss');
    this.missed.push(t.item);
    storage.recordWordInteraction(t.item.id, 'wrong', { type: 'word-rain' });
    this.updateHud();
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
            <p class="wr-result-label">${this.mistakeBank ? 'Ôn Từ Sai' : (this.practice ? 'Ôn Lại Từ Bị Lỡ' : 'Kết Thúc Lượt Chơi')}</p>
            <div class="wr-result-score">${this.score}</div>
            <p class="wr-result-unit">điểm</p>
            <div class="wr-result-badge" id="wrBestBadge" hidden></div>
          </div>
          <div class="wr-result-stats">
            <div><strong>${this.hits}</strong><span>từ gõ đúng</span></div>
            <div><strong>x${this.bestCombo}</strong><span>combo cao nhất</span></div>
            <div><strong>${accuracy}%</strong><span>độ chính xác</span></div>
            <div><strong>${uniqueMissed.length}</strong><span>từ bị lỡ</span></div>
          </div>

          ${this.mistakeBank ? `
          <div class="wr-rank-panel" id="wrRankPanel">
            <p class="wr-rank-note">Ôn từ sai không tính vào bảng xếp hạng.</p>
          </div>` : `
          <div class="wr-rank-panel" id="wrRankPanel">
            <div class="wr-rank-title">Bảng Xếp Hạng Mưa Từ</div>
            ${!this.practice && !this.ranked
              ? '<p class="wr-rank-unranked">Lượt này không tính xếp hạng: chỉ tính khi chọn <strong>Tất cả 10 chặng</strong> và trạng thái <strong>Tất cả</strong>.</p>'
              : ''}
            <div class="wr-rank-body" id="wrRankBody">
              ${this.practice
                ? '<p class="wr-rank-note">Lượt ôn lại từ lỡ không tính vào bảng xếp hạng.</p>'
                : '<div class="wr-rank-loading"><span></span><span></span><span></span></div>'}
            </div>
          </div>`}

          ${uniqueMissed.length ? `
            <div class="wr-missed">
              <div class="wr-missed-head">
                <span>Từ bị lỡ (${uniqueMissed.length})</span>
                <span class="wr-missed-tag">${this.mistakeBank ? 'Vẫn trong Sổ từ sai' : 'Đã lưu vào Sổ từ sai'}</span>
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
      else this.start(this.sourceWords, { ranked: this.rankedRound });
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
      launchConfetti(this.container.querySelector('.wr-result-card'));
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

    const champion = top[0];
    const inTop = me && top.some(u => u.uid === me.uid);
    let html = `
      <div class="wr-champion">
        <span class="wr-champion-icon">${ICONS.trophy(20)}</span>
        <span>Người dẫn đầu: <strong>${escapeHtml(champion.displayName || 'Học viên')}</strong> với <strong>${Number(champion.score) || 0}</strong> điểm</span>
      </div>
      <ol class="wr-rank-list">${top.map((u, i) => row(u, i, me && u.uid === me.uid)).join('')}</ol>`;

    if (me && !inTop && rankInfo && best > 0) {
      html += `<ol class="wr-rank-list wr-rank-self">${row({ displayName: me.displayName, photoURL: me.photoURL, score: best }, rankInfo.rank - 1, true)}</ol>`;
    }
    if (me && rankInfo && best > 0) {
      html += `<p class="wr-rank-note">Bạn đang xếp hạng <strong>#${rankInfo.rank}</strong> trên ${rankInfo.total} người chơi.</p>`;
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
