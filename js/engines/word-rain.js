// ==========================================================================
// MYENGLISHLIB - MƯA TỪ (WORD RAIN) ENGINE
// Nghĩa tiếng Việt rơi xuống, người chơi gõ từ tiếng Anh trước khi chạm đáy.
// Hết 3 tim là kết thúc, điểm cao nhất được đưa lên bảng xếp hạng.
// ==========================================================================

import { storage } from '../core/storage.js';
import { auth } from '../core/firebase.js';
import { authManager } from '../core/auth.js';
import { audioPlayer } from '../shared/audio.js';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { ICONS } from '../utils/icons.js';
import { normalizeAnswer, acceptedAnswers, promptOf, hintOf } from './word-rain-rules.js';
import { submitGameScore, fetchTopScores, fetchRankInfo, getLocalBest } from '../core/game-scores.js';

export const WORD_RAIN_GAME_ID = 'wordRain';

const LIVES = 3;
const MAX_COMBO_MULTIPLIER = 5;
const SOUND_KEY = 'myenglishlib_wordrain_sound';

export class WordRainEngine {
  constructor(container, options = {}) {
    this.container = container;
    this.onComplete = options.onComplete || null;
    this.onReconfigure = null;
    this.allWords = options.allWords || [];
    this.soundOn = this.readSoundPref();
    this.rafId = null;
    this.timers = new Set();
    this._onVisibility = () => { if (document.hidden && this.running && !this.paused) this.pause(); };
    document.addEventListener('visibilitychange', this._onVisibility);
    this.buildPromptIndex();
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
  start(words, { practice = false } = {}) {
    this.stopLoop();
    this.sourceWords = words;
    this.practice = practice;
    this.pool = shuffle(words.filter(w => acceptedAnswers(w.word).length > 0));
    this.poolIndex = 0;
    this.tiles = [];
    this.lives = LIVES;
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
    this.renderShell();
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
            <span class="wr-score">Điểm: <strong id="wrScore">0</strong></span>
            <span class="wr-combo" id="wrCombo" hidden>Combo x1</span>
          </div>
          <div class="wr-hud-right">
            <span class="wr-level" id="wrLevel">Cấp 1</span>
            <div class="wr-lives" id="wrLives" aria-label="Số tim còn lại"></div>
            <button type="button" class="wr-icon-btn" id="wrSoundBtn" title="Bật/tắt đọc từ"></button>
            <button type="button" class="wr-icon-btn" id="wrPauseBtn" title="Tạm dừng" aria-label="Tạm dừng">${ICONS.pause(18)}</button>
          </div>
        </div>
        <div class="wr-area" id="wrArea">
          <div class="wr-floor"><span>vạch đáy</span></div>
          <div class="wr-overlay" id="wrOverlay"></div>
        </div>
        <div class="wr-input-row">
          <input type="text" class="wr-input" id="wrInput" placeholder="Gõ từ tiếng Anh..." autocomplete="off"
                 autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gõ từ tiếng Anh" disabled>
        </div>
        <p class="wr-help">Gõ đúng là phá ô · Enter để xác nhận · Esc để xoá · gõ đúng liên tiếp tăng combo</p>
      </div>
    `;

    this.area = this.container.querySelector('#wrArea');
    this.overlay = this.container.querySelector('#wrOverlay');
    this.input = this.container.querySelector('#wrInput');
    this.renderLives();
    this.renderSoundBtn();

    this.input.addEventListener('input', () => this.onType());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.onEnter(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.input.value = ''; this.onType(); }
    });
    this.container.querySelector('#wrPauseBtn').addEventListener('click', () => {
      if (!this.running) return;
      this.paused ? this.resume() : this.pause();
    });
    this.container.querySelector('#wrSoundBtn').addEventListener('click', () => {
      this.soundOn = !this.soundOn;
      try { localStorage.setItem(SOUND_KEY, this.soundOn ? 'on' : 'off'); } catch (e) {}
      this.renderSoundBtn();
    });
  }

  renderLives() {
    const el = this.container.querySelector('#wrLives');
    if (!el) return;
    el.setAttribute('aria-label', `Còn ${this.lives}/${LIVES} tim`);
    el.innerHTML = Array.from({ length: LIVES }, (_, i) =>
      `<span class="wr-heart ${i < this.lives ? '' : 'is-lost'}">${ICONS.heart(20, 2.5)}</span>`).join('');
  }

  renderSoundBtn() {
    const btn = this.container.querySelector('#wrSoundBtn');
    if (!btn) return;
    btn.classList.toggle('is-off', !this.soundOn);
    btn.setAttribute('aria-label', this.soundOn ? 'Tắt đọc từ' : 'Bật đọc từ');
    btn.innerHTML = this.soundOn ? ICONS.speakerLoud(18) : ICONS.speakerOff(18);
  }

  updateHud() {
    const s = this.container.querySelector('#wrScore');
    if (s) s.textContent = this.score;
    const c = this.container.querySelector('#wrCombo');
    if (c) {
      c.hidden = this.combo < 2;
      c.textContent = `Combo x${Math.min(this.combo, MAX_COMBO_MULTIPLIER)}`;
    }
    const l = this.container.querySelector('#wrLevel');
    if (l) l.textContent = `Cấp ${this.level()}`;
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
  level() { return 1 + Math.floor(this.elapsed / 30); }
  baseSpeed() { return Math.min(45 + this.elapsed * 0.9, 150); }         // px/giây
  spawnInterval() { return Math.max(900, 2600 - this.elapsed * 22); }     // ms
  maxTiles() { return Math.min(3 + Math.floor(this.elapsed / 20), 8); }

  loop(ts) {
    if (!this.running || this.paused) return;
    const dt = Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;
    this.elapsed += dt;

    this.spawnIn -= dt * 1000;
    if (this.spawnIn <= 0 && this.tiles.length < this.maxTiles()) {
      this.spawnTile();
      this.spawnIn = this.spawnInterval();
    }

    const floorY = this.area.clientHeight - 30;
    const halfY = floorY / 2;
    for (const t of [...this.tiles]) {
      t.y += t.speed * dt;
      t.el.style.transform = `translate(${t.x}px, ${t.y}px)`;
      if (!t.hintShown && t.y > halfY) {
        t.hintShown = true;
        t.el.querySelector('.wr-tile-hint').textContent = hintOf(t.item.word);
        t.el.classList.add('has-hint');
      }
      if (!t.danger && t.y + t.h > floorY - 70) {
        t.danger = true;
        t.el.classList.add('is-danger');
      }
      if (t.y + t.h >= floorY) this.missTile(t);
      if (!this.running) return;
    }

    if (Math.floor(this.elapsed) !== this._lastSec) {
      this._lastSec = Math.floor(this.elapsed);
      this.updateHud();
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
      if (!onScreen.has(promptOf(w))) return w;
    }
    return null;
  }

  spawnTile() {
    const item = this.nextWord();
    if (!item) return;
    const prompt = promptOf(item);
    const el = document.createElement('div');
    el.className = 'wr-tile';
    el.innerHTML = `<span class="wr-tile-text"></span><span class="wr-tile-hint"></span>`;
    el.querySelector('.wr-tile-text').textContent = prompt;
    this.area.appendChild(el);

    const areaW = this.area.clientWidth;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    // Chọn vị trí x ít chồng lên các ô vừa xuất hiện nhất
    let bestX = 10, bestGap = -Infinity;
    for (let i = 0; i < 10; i++) {
      const x = 10 + Math.random() * Math.max(1, areaW - w - 20);
      const gap = Math.min(Infinity, ...this.tiles.filter(t => t.y < h * 2.5)
        .map(t => Math.max(t.x - (x + w), x - (t.x + t.w))));
      if (gap > bestGap) { bestGap = gap; bestX = x; }
      if (gap > 20) break;
    }

    const answers = new Set([...acceptedAnswers(item.word), ...(this.promptIndex.get(prompt) || [])]);
    const tile = {
      id: this.nextId++, item, prompt, answers, el, w, h,
      x: bestX, y: -h,
      speed: this.baseSpeed() * (0.85 + Math.random() * 0.3),
      hintShown: false, danger: false
    };
    el.style.transform = `translate(${tile.x}px, ${tile.y}px)`;
    this.tiles.push(tile);
    this.markTargets();
  }

  removeTile(t, cls, ms = 450) {
    this.tiles = this.tiles.filter(x => x !== t);
    t.el.classList.add(cls);
    this.later(() => t.el.remove(), ms);
  }

  floatText(x, y, text, cls) {
    const f = document.createElement('div');
    f.className = `wr-float ${cls}`;
    f.textContent = text;
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    this.area.appendChild(f);
    this.later(() => f.remove(), 900);
  }

  // ---------------------------------------------------------------- input
  matchingTiles(n) {
    return this.tiles.filter(t => t.answers.has(n)).sort((a, b) => b.y - a.y);
  }

  markTargets() {
    const n = normalizeAnswer(this.input?.value);
    this.tiles.forEach(t => {
      const hit = !!n && [...t.answers].some(a => a.startsWith(n));
      t.el.classList.toggle('is-target', hit);
    });
  }

  onType() {
    if (!this.running) return;
    this.input.classList.remove('is-wrong');
    const n = normalizeAnswer(this.input.value);
    this.markTargets();
    if (!n) return;
    const matches = this.matchingTiles(n);
    if (matches.length === 0) return;
    // Nếu còn ô khác có đáp án dài hơn bắt đầu bằng chữ đang gõ → chờ Enter
    const ambiguous = this.tiles.some(t => [...t.answers].some(a => a.length > n.length && a.startsWith(n)));
    if (!ambiguous) this.hitTile(matches[0]);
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
    this.input.classList.remove('is-wrong');
    void this.input.offsetWidth;
    this.input.classList.add('is-wrong');
    this.input.select();
  }

  hitTile(t) {
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const points = 10 * Math.min(this.combo, MAX_COMBO_MULTIPLIER);
    this.score += points;
    this.hits++;
    this.input.value = '';
    this.removeTile(t, 'is-hit');
    this.floatText(t.x + t.w / 2, t.y, `+${points}`, 'is-plus');
    this.markTargets();
    this.updateHud();
    storage.recordWordInteraction(t.item.id, 'correct', { type: 'word-rain' });
    if (this.soundOn) audioPlayer.speak(t.item.word.replace(/\([^)]*\)/g, '').split('/')[0], 1);
  }

  missTile(t) {
    this.removeTile(t, 'is-missed', 700);
    this.lives--;
    this.combo = 0;
    this.missed.push(t.item);
    storage.recordWordInteraction(t.item.id, 'wrong', { type: 'word-rain' });
    this.renderLives();
    this.updateHud();
    this.floatText(this.area.clientWidth / 2, this.area.clientHeight - 90,
      `Lỡ mất: ${t.prompt} = ${t.item.word}`, 'is-miss');
    this.area.classList.remove('is-flash');
    void this.area.offsetWidth;
    this.area.classList.add('is-flash');
    if (this.lives <= 0) this.gameOver();
  }

  // ---------------------------------------------------------------- end
  gameOver() {
    this.running = false;
    this.stopLoop();
    this.input.disabled = true;
    this.tiles.forEach(t => t.el.classList.add('is-frozen'));
    this.showOverlay(`<div class="wr-overlay-title">Hết tim!</div>`);
    this.later(() => this.renderResult(), 1100);
  }

  async renderResult() {
    const topBar = this.container.closest('section')?.querySelector('.exercise-top-bar');
    if (topBar) topBar.style.display = 'none';

    const total = this.hits + this.missed.length;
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

    const prevBest = getLocalBest(WORD_RAIN_GAME_ID);
    const minutes = Math.floor(this.elapsed / 60);
    const seconds = Math.floor(this.elapsed % 60);
    const uniqueMissed = [...new Map(this.missed.map(w => [w.id, w])).values()];

    this.container.innerHTML = `
      <div class="wr-result">
        <div class="wr-result-card">
          <div class="wr-result-head">
            <p class="wr-result-label">${this.practice ? 'Ôn Lại Từ Bị Lỡ' : 'Kết Thúc Lượt Chơi'}</p>
            <div class="wr-result-score">${this.score}</div>
            <p class="wr-result-unit">điểm</p>
            <div class="wr-result-badge" id="wrBestBadge" hidden></div>
          </div>
          <div class="wr-result-stats">
            <div><strong>${this.hits}</strong><span>từ gõ đúng</span></div>
            <div><strong>x${this.bestCombo}</strong><span>combo cao nhất</span></div>
            <div><strong>${this.level()}</strong><span>cấp đạt được</span></div>
            <div><strong>${minutes}:${String(seconds).padStart(2, '0')}</strong><span>thời gian</span></div>
          </div>

          <div class="wr-rank-panel" id="wrRankPanel">
            <div class="wr-rank-title">Bảng Xếp Hạng Mưa Từ</div>
            <div class="wr-rank-body" id="wrRankBody">
              ${this.practice
                ? '<p class="wr-rank-note">Lượt ôn lại từ lỡ không tính vào bảng xếp hạng.</p>'
                : '<div class="wr-rank-loading"><span></span><span></span><span></span></div>'}
            </div>
          </div>

          ${uniqueMissed.length ? `
            <div class="wr-missed">
              <div class="wr-missed-head">
                <span>Từ bị lỡ (${uniqueMissed.length})</span>
                <span class="wr-missed-tag">Đã lưu vào Sổ từ sai</span>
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
            <button type="button" class="btn-3d-secondary" id="wrReconfig">Thiết Lập Bài Mới</button>
          </div>
        </div>
      </div>
    `;

    this.container.querySelector('#wrPlayAgain').addEventListener('click', () => this.start(this.sourceWords));
    this.container.querySelector('#wrRetryMissed')?.addEventListener('click', () => this.start(uniqueMissed, { practice: true }));
    this.container.querySelector('#wrReconfig').addEventListener('click', () => this.onReconfigure?.());

    if (this.onComplete) this.onComplete({ score: this.score, hits: this.hits, total });
    if (!this.practice) await this.loadRanking(prevBest);
  }

  async loadRanking(prevBest) {
    const body = this.container.querySelector('#wrRankBody');
    const badge = this.container.querySelector('#wrBestBadge');
    const score = this.score;
    const stats = { score, wordsHit: this.hits, bestCombo: this.bestCombo };

    let best = Math.max(prevBest, score);
    try {
      if (score > 0) best = (await submitGameScore(WORD_RAIN_GAME_ID, stats)).best;
    } catch (e) {
      console.warn('[WordRain] Không lưu được điểm:', e);
    }
    const isNewBest = score > 0 && score > prevBest && score >= best;
    if (badge) {
      badge.hidden = false;
      badge.className = `wr-result-badge ${isNewBest ? 'is-new' : ''}`;
      badge.textContent = isNewBest ? 'Kỷ lục mới!' : `Kỷ lục của bạn: ${best}`;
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
