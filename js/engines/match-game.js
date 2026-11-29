// ==========================================================================
// MYENGLISHLIB - GHÉP CẶP (game 60 giây)
// Bàn 16 thẻ trộn lẫn (chữ Anh / thẻ loa ↔ nghĩa Việt), chạm hai thẻ cùng
// nghĩa để ghép. Dọn sạch bàn: +5 giây và chia bàn mới khó hơn. Ghép liên tiếp tăng combo,
// đạt mốc được Đóng Băng / Gợi Ý. Quy tắc ở js/core/practice/match-rules.js; file này chỉ vẽ,
// hẹn giờ và ghi kết quả qua `recorder` (Sổ từ sai, Mục tiêu hôm nay, ôn ngắt quãng).
// Game thời gian thực như Mưa Từ: không lưu để khôi phục. CSS: css/match-game.css.
// ==========================================================================

import {
  matchGameId, MATCH_MODE_LABELS, comboTimeBonus, ROUND_SECONDS, CLEAR_BONUS_SECONDS, WRONG_PENALTY_SECONDS, FREEZE_SECONDS,
  POWER_CAP, MIN_POOL, buildLevels, levelFor, comboMultiplier, pairPoints, powerEarned, dealTiles, isPair
} from '../core/practice/match-rules.js';
import { storageRecorder } from '../core/session/storage-recorder.js';
import { submitGameScore, fetchTopScores, fetchRankInfo, getLocalBest, currentPlayer } from '../core/game-scores.js';
import { promptOf, hintWord } from './word-rain-rules.js';
import { audioPlayer } from '../shared/audio.js';
import { sfx } from '../shared/sfx.js';
import { answerBurst } from '../components/particles.js';
import { celebrate, launchConfetti } from '../components/confetti.js';
import { countUp } from '../components/motion.js';
import { escapeHtml } from '../utils/sanitize.js';

const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"></path></svg>';
const SNOW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1 19.1 4.9"></path></svg>';
const BULB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"></path></svg>';
const TICK_MS = 100;

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class MatchGameEngine {
  /**
   * @param {HTMLElement} container
   * @param {{ allWords?: object[], onComplete?: Function, signIn?: () => Promise<unknown>, recorder?: typeof storageRecorder }} [options]
   */
  constructor(container, { allWords = [], onComplete, signIn = null, recorder = storageRecorder } = {}) {
    this.container = container;
    this.allWords = allWords;
    this.onComplete = onComplete;
    this.signIn = signIn;
    this.onReconfigure = null;
    this.recorder = recorder;
    this.timers = new Set();
    this.onVisibility = () => { if (document.hidden) this.pausedAt ??= performance.now(); else this.resumeClock(); };
  }

  /** @param {object[]} words @param {{ ranked?: boolean, mode?: 'text'|'audio'|'down' }} [opts] */
  start(words, { ranked = false, mode = 'text' } = {}) {
    this.destroy();
    this.sourceWords = words;
    this.ranked = ranked;
    this.mode = mode;
    this.gameId = matchGameId(mode);
    this.levels = buildLevels(mode);
    const byId = new Map();
    words.forEach(w => byId.set(w.id, w));
    if (byId.size < MIN_POOL) shuffle(this.allWords).forEach(w => { if (byId.size < MIN_POOL * 2 && !byId.has(w.id)) byId.set(w.id, w); });
    this.pool = [...byId.values()];
    this.wordById = byId;
    this.deck = [];
    this.round = 0;
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.pairs = 0;
    this.wrong = 0;
    this.missed = new Map();
    this.powers = { freeze: 0, hint: 0 };
    this.timeLeft = ROUND_SECONDS * 1000;
    this.freezeUntil = 0;
    this.busy = false;
    this.selected = null;
    this.running = true;
    this.renderShell();
    this.deal();
    this.lastTick = performance.now();
    this.interval = setInterval(() => this.tick(), TICK_MS);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  destroy() {
    this.running = false;
    clearInterval(this.interval);
    this.timers.forEach(t => clearTimeout(t));
    this.timers.clear();
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  later(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
  }

  // ---------------------------------------------------------------- khung
  renderShell() {
    this.container.innerHTML = `
      <div class="mg-card" id="mgCard">
        <div class="mg-hud">
          <span class="mg-score">Điểm <strong id="mgScore">0</strong></span>
          <span class="mg-combo" id="mgCombo">x1</span>
          <div class="mg-powers">
            <button type="button" class="mg-power is-freeze" id="mgFreeze" disabled title="Đóng Băng: dừng đồng hồ ${FREEZE_SECONDS} giây (ghép 5 cặp liên tiếp để nhận)">${SNOW}<span id="mgFreezeN">0</span></button>
            <button type="button" class="mg-power" id="mgHint" disabled title="Gợi Ý: một cặp sáng lên (ghép 8 cặp liên tiếp để nhận)">${BULB}<span id="mgHintN">0</span></button>
          </div>
          <span class="mg-time" id="mgTime">${ROUND_SECONDS}</span>
        </div>
        <div class="mg-bar" id="mgBar"><i id="mgBarFill"></i></div>
        <div class="mg-board" id="mgBoard"></div>
        <p class="mg-level" id="mgLevel"></p>
      </div>`;
    this.board = this.container.querySelector('#mgBoard');
    this.board.addEventListener('click', (e) => this.onTap(e.target.closest('.mg-tile')));
    this.container.querySelector('#mgFreeze').addEventListener('click', () => this.useFreeze());
    this.container.querySelector('#mgHint').addEventListener('click', () => this.useHint());
    this.updateHud();
  }

  tileHtml(t) {
    const w = this.wordById.get(t.wordId);
    let inner;
    if (t.kind === 'en') inner = `<span>${escapeHtml(hintWord(w.word))}</span>`;
    else if (t.kind === 'audio') inner = SPEAKER;
    else inner = `<span>${escapeHtml(promptOf(w))}</span>`;
    const label = t.kind === 'audio' ? ' aria-label="Thẻ loa: chạm để nghe"' : '';
    return `<button type="button" class="mg-tile is-${t.kind}" data-key="${t.key}"${label}>${inner}</button>`;
  }

  /** Lấy `n` từ khác nhau cho bàn mới; hết thì xáo lại cả bộ. */
  takeWords(n) {
    if (this.deck.length < n) {
      const rest = shuffle(this.pool.filter(w => !this.deck.includes(w)));
      this.deck = this.deck.concat(rest);
    }
    return this.deck.splice(-n);
  }

  deal() {
    this.round++;
    this.selected = null;
    const level = levelFor(this.round, this.levels);
    this.level = level;
    const words = this.takeWords(Math.min(level.pairs, this.pool.length));
    this.tiles = dealTiles(words, level);
    this.tileByKey = new Map(this.tiles.map(t => [t.key, t]));
    this.left = words.length;
    this.board.classList.toggle('is-small', this.tiles.length < 16);
    this.board.innerHTML = this.tiles.map(t => this.tileHtml(t)).join('');
    this.board.querySelectorAll('.mg-tile').forEach((el, i) => {
      el.style.setProperty('--mg-delay', `${i * 18}ms`);
      el.classList.add('is-in');
      // Gỡ is-in khi vào xong: nếu không, bỏ is-bad / is-selected sẽ chạy lại hoạt ảnh vào (thẻ biến mất rồi hiện lại)
      el.addEventListener('animationend', (e) => { if (e.animationName === 'motionRise') el.classList.remove('is-in'); });
    });
    const levelEl = this.container.querySelector('#mgLevel');
    levelEl.className = 'mg-level';
    levelEl.innerHTML = `<strong>Bàn ${this.round}</strong> · ${escapeHtml(level.label)}`;
    if (level.down) {
      // Thẻ úp: cho xem trước rồi mới úp; đồng hồ dừng lúc xem
      this.busy = true;
      this.freezeUntil = Math.max(this.freezeUntil, performance.now() + level.peekMs);
      this.later(() => {
        this.board.querySelectorAll('.mg-tile').forEach(el => el.classList.add('is-down'));
        this.busy = false;
      }, level.peekMs);
    }
  }

  // ---------------------------------------------------------------- đồng hồ
  tick() {
    if (!this.running) return;
    const now = performance.now();
    const dt = now - this.lastTick;
    this.lastTick = now;
    if (this.pausedAt != null) return;
    const frozen = now < this.freezeUntil;
    if (!frozen) this.timeLeft -= dt;
    if (this.timeLeft <= 0) { this.finish(); return; }
    this.updateTime(frozen);
  }

  resumeClock() {
    if (this.pausedAt == null) return;
    this.pausedAt = null;
    this.lastTick = performance.now();
  }

  updateTime(frozen = performance.now() < this.freezeUntil) {
    const s = Math.max(0, this.timeLeft / 1000);
    const low = s <= 10 && !frozen;
    const timeEl = this.container.querySelector('#mgTime');
    if (!timeEl) return;
    timeEl.textContent = Math.ceil(s);
    timeEl.classList.toggle('is-low', low);
    timeEl.classList.toggle('is-frozen', frozen);
    const bar = this.container.querySelector('#mgBar');
    bar.classList.toggle('is-low', low);
    bar.classList.toggle('is-frozen', frozen);
    this.container.querySelector('#mgBarFill').style.width = `${Math.min(100, (s / ROUND_SECONDS) * 100)}%`;
    this.container.querySelector('#mgCard')?.classList.toggle('is-frozen', frozen);
  }

  updateHud() {
    const q = id => this.container.querySelector(id);
    if (!q('#mgScore')) return;
    q('#mgScore').textContent = this.score;
    const combo = q('#mgCombo');
    combo.textContent = `x${comboMultiplier(this.combo)}${this.combo >= 2 ? ` · ${this.combo} liên tiếp` : ''}`;
    combo.className = 'mg-combo' + (this.combo >= 8 ? ' is-blaze' : this.combo >= 3 ? ' is-hot' : '');
    q('#mgFreezeN').textContent = this.powers.freeze;
    q('#mgHintN').textContent = this.powers.hint;
    q('#mgFreeze').disabled = !this.powers.freeze || !this.running;
    q('#mgHint').disabled = !this.powers.hint || !this.running;
    q('#mgFreeze').classList.toggle('has-power', this.powers.freeze > 0);
    q('#mgHint').classList.toggle('has-power', this.powers.hint > 0);
    this.updateTime();
  }

  // ---------------------------------------------------------------- chạm thẻ
  onTap(el) {
    if (!el || !this.running || this.busy) return;
    if (el.classList.contains('is-ok') || el.classList.contains('is-gone')) return;
    const tile = this.tileByKey.get(el.dataset.key);
    if (!tile) return;
    if (tile.kind === 'audio') {
      audioPlayer.speak(hintWord(this.wordById.get(tile.wordId).word));
      el.classList.remove('is-playing');
      void el.offsetWidth;
      el.classList.add('is-playing');
    }
    const down = this.level.down;
    if (el.classList.contains('is-down')) el.classList.remove('is-down');

    if (!this.selected) {
      this.selected = el;
      el.classList.add('is-selected');
      if (tile.kind !== 'audio') sfx.key();
      return;
    }
    if (this.selected === el) {
      if (!down) { el.classList.remove('is-selected'); this.selected = null; }
      return;
    }
    const firstTile = this.tileByKey.get(this.selected.dataset.key);
    if (!down && firstTile.side === tile.side) {            // cùng phía: đổi lựa chọn
      this.selected.classList.remove('is-selected');
      this.selected = el;
      el.classList.add('is-selected');
      return;
    }
    const a = this.selected;
    this.selected = null;
    a.classList.remove('is-selected');
    this.board.querySelectorAll('.is-hint').forEach(x => x.classList.remove('is-hint'));
    if (isPair(firstTile, tile)) this.matched(a, el, tile);
    else this.mismatched(a, el, firstTile, tile);
  }

  matched(a, b, tile) {
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.pairs++;
    this.left--;
    this.score += pairPoints(this.combo);
    a.classList.add('is-ok');
    b.classList.add('is-ok');
    answerBurst(b, this.combo);
    sfx.answer(true, this.combo);
    this.recorder.recordAnswer(tile.wordId, true, { type: 'match' });
    // Chuỗi liên tục chạm mốc 5, 10, 15…: thêm giờ, báo ở thanh trên cùng
    const bonus = comboTimeBonus(this.combo);
    if (bonus) {
      this.timeLeft += bonus * 1000;
      if (this.left > 0) this.floatText(`+${bonus}s`, 'is-hud');   // cặp cuối bàn: gộp vào số giây dọn bàn
    }
    const power = powerEarned(this.combo);
    if (power && this.powers[power] < POWER_CAP) {
      this.powers[power]++;
      const btn = this.container.querySelector(power === 'freeze' ? '#mgFreeze' : '#mgHint');
      btn.classList.remove('is-got');
      void btn.offsetWidth;
      btn.classList.add('is-got');
      this.floatText(power === 'freeze' ? '+ Đóng Băng' : '+ Gợi Ý', power === 'freeze' ? 'is-frozen' : '');
    }
    const scoreEl = this.container.querySelector('#mgScore');
    scoreEl.classList.remove('is-bump');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('is-bump');
    this.updateHud();
    this.later(() => { a.classList.add('is-gone'); b.classList.add('is-gone'); }, 620);   // sau hoạt ảnh mgMatchOut
    if (this.left === 0) this.boardCleared(bonus);
  }

  mismatched(a, b, ta, tb) {
    const down = this.level.down;
    this.combo = 0;
    this.wrong++;
    a.classList.add('is-bad');
    b.classList.add('is-bad');
    sfx.answer(false, 0);
    if (!down) {
      // Ghép sai ở bàn ngửa: phạt giờ, ghi sai cho từ ở thẻ "từ" (người học hiểu sai nghĩa của nó)
      this.timeLeft = Math.max(0, this.timeLeft - WRONG_PENALTY_SECONDS * 1000);
      const wordTile = ta.side === 'word' ? ta : tb.side === 'word' ? tb : null;
      if (wordTile) {
        const w = this.wordById.get(wordTile.wordId);
        this.missed.set(w.id, w);
        this.recorder.recordAnswer(w.id, false, { type: 'match' });
      }
    }
    this.busy = true;
    this.later(() => {
      a.classList.remove('is-bad');
      b.classList.remove('is-bad');
      if (down) { a.classList.add('is-down'); b.classList.add('is-down'); }   // bàn úp: úp lại, không phạt giờ
      this.busy = false;
    }, down ? 700 : 480);   // đủ cho cú rung mgShake
    this.updateHud();
  }

  boardCleared(comboBonus = 0) {
    this.timeLeft += CLEAR_BONUS_SECONDS * 1000;
    this.floatText(`+${CLEAR_BONUS_SECONDS + comboBonus}s`, 'is-hud');
    const levelEl = this.container.querySelector('#mgLevel');
    levelEl.className = 'mg-level is-clear';
    levelEl.textContent = `Xong bàn ${this.round}!`;
    sfx.milestone(Math.max(this.combo, 5));
    this.busy = true;
    this.later(() => { this.busy = false; if (this.running) { this.deal(); this.updateHud(); } }, 900);
  }

  floatText(text, cls = '') {
    const card = this.container.querySelector('#mgCard');
    if (!card) return;
    const f = document.createElement('div');
    f.className = `mg-float ${cls}`;
    f.textContent = text;
    card.appendChild(f);
    this.later(() => f.remove(), 1150);
  }

  // ---------------------------------------------------------------- phần thưởng
  useFreeze() {
    if (!this.powers.freeze || !this.running) return;
    this.powers.freeze--;
    this.freezeUntil = Math.max(performance.now(), this.freezeUntil) + FREEZE_SECONDS * 1000;
    this.floatText(`Đóng băng ${FREEZE_SECONDS} giây`, 'is-frozen');
    sfx.key();
    this.updateHud();
  }

  useHint() {
    if (!this.powers.hint || !this.running || this.busy) return;
    const live = this.tiles.filter(t => {
      const el = this.board.querySelector(`[data-key="${t.key}"]`);
      return el && !el.classList.contains('is-ok') && !el.classList.contains('is-gone');
    });
    if (!live.length) return;
    this.powers.hint--;
    const wordId = live[Math.floor(Math.random() * live.length)].wordId;
    this.tiles.filter(t => t.wordId === wordId).forEach(t => {
      const el = this.board.querySelector(`[data-key="${t.key}"]`);
      el?.classList.remove('is-down');
      el?.classList.add('is-hint');
    });
    sfx.key();
    this.updateHud();
  }

  // ---------------------------------------------------------------- kết thúc
  finish() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.interval);
    this.timeLeft = 0;
    this.updateHud();
    sfx.end();
    const prevBest = getLocalBest(this.gameId);
    const cleared = this.round - 1;
    const acc = this.pairs + this.wrong ? Math.round((this.pairs / (this.pairs + this.wrong)) * 100) : 0;
    const missed = [...this.missed.values()];
    this.container.innerHTML = `
      <div class="mg-result">
        <div class="mg-result-card">
          <p class="mg-result-label">Hết giờ</p>
          <div class="mg-result-score" id="mgResultScore">${this.score}</div>
          <p class="mg-result-unit">điểm</p>
          <div class="mg-result-badge" id="mgBestBadge" hidden></div>
          <p class="mg-result-stats">
            <span><strong>${this.pairs}</strong>cặp đúng</span>
            <span><strong>${cleared}</strong>bàn dọn sạch</span>
            <span><strong>x${this.bestCombo}</strong>combo</span>
            <span><strong>${acc}%</strong>chính xác</span>
          </p>
          ${this.ranked ? `<div class="mg-rank" id="mgRank"><p class="mg-rank-title">Bảng Xếp Hạng Ghép Cặp · ${MATCH_MODE_LABELS[this.mode] || ''}</p><div id="mgRankBody" class="mg-rank-note">Đang tải…</div></div>` : ''}
          ${missed.length ? `
          <div class="mg-missed">
            <p class="mg-missed-head">Ghép sai (${missed.length})<span>đã lưu vào Sổ từ sai</span></p>
            <ul>${missed.map(w => `<li><strong>${escapeHtml(hintWord(w.word))}</strong><span>${escapeHtml(promptOf(w))}</span></li>`).join('')}</ul>
          </div>` : ''}
          <div class="mg-result-actions">
            <button type="button" class="btn-3d-primary" id="mgAgain">Chơi Lại</button>
            ${missed.length ? '<button type="button" class="btn-3d-secondary" id="mgRetry">Ôn Từ Ghép Sai</button>' : ''}
            <button type="button" class="btn-3d-secondary" id="mgReconfig">Thiết Lập Bài Mới</button>
          </div>
        </div>
      </div>`;
    const scoreEl = this.container.querySelector('#mgResultScore');
    countUp(scoreEl, this.score, { landClass: 'is-landed' });
    this.container.querySelector('#mgAgain').addEventListener('click', () => this.start(this.sourceWords, { ranked: this.ranked, mode: this.mode }));
    this.container.querySelector('#mgRetry')?.addEventListener('click', () => this.start(missed, { ranked: false, mode: this.mode }));
    this.container.querySelector('#mgReconfig').addEventListener('click', () => this.onReconfigure?.());
    this.onComplete?.({ score: this.score, pairs: this.pairs });
    this.saveScore(prevBest);
  }

  async saveScore(prevBest) {
    const badge = this.container.querySelector('#mgBestBadge');
    const score = this.ranked ? this.score : 0;
    let best = Math.max(prevBest, score);
    try {
      if (score > 0) best = (await submitGameScore(this.gameId, { score, wordsHit: this.pairs, bestCombo: this.bestCombo })).best;
    } catch (e) {
      console.warn('[Match] Không lưu được điểm:', e);
    }
    const isNewBest = score > 0 && score > prevBest && score >= best;
    if (badge && (this.ranked || best > 0)) {
      badge.hidden = false;
      badge.className = `mg-result-badge${isNewBest ? ' is-new' : ''}`;
      badge.textContent = isNewBest ? 'Kỷ lục mới!' : `Kỷ lục của bạn: ${best}`;
    }
    if (isNewBest) { celebrate(); sfx.fanfare(); }
    else if (this.score > 0) launchConfetti(this.container.querySelector('.mg-result-card'), { count: 30 });
    if (this.ranked) this.loadRanking(best);
  }

  /** Top 5 của chế độ đang chơi; người chơi ngoài top thấy thêm hạng của mình; khách thấy nút đăng nhập. */
  async loadRanking(best) {
    const body = this.container.querySelector('#mgRankBody');
    if (!body) return;
    const me = currentPlayer();
    try {
      const [top, rankInfo] = await Promise.all([
        fetchTopScores(this.gameId, 5),
        me && best > 0 ? fetchRankInfo(this.gameId, best) : Promise.resolve(null)
      ]);
      if (!this.container.contains(body)) return;
      const row = (u, pos, isMe) => `<li class="${isMe ? 'is-me' : ''}"><span class="mg-rank-pos">${pos}</span><span class="mg-rank-name">${escapeHtml(u.displayName || 'Học viên')}${isMe ? ' (bạn)' : ''}</span><strong>${Number(u.score) || 0}</strong></li>`;
      const inTop = me && top.some(u => u.uid === me.uid);
      let html = top.length
        ? `<ol>${top.map((u, i) => row(u, i + 1, me && u.uid === me.uid)).join('')}</ol>`
        : '<p class="mg-rank-note">Chưa có ai trên bảng. Hãy là người đầu tiên!</p>';
      if (me && !inTop && rankInfo) html += `<ol class="mg-rank-self">${row({ ...me, score: best }, rankInfo.rank, true)}</ol>`;
      body.className = 'mg-rank-list';
      body.innerHTML = html + (me ? '' : this.loginHtml());
    } catch (e) {
      console.warn('[Match] Không tải được bảng xếp hạng:', e);
      body.className = 'mg-rank-note';
      body.innerHTML = 'Chưa tải được bảng xếp hạng. Kiểm tra kết nối mạng rồi thử lại sau.' + (me ? '' : this.loginHtml());
    }
    this.bindLogin(body);
  }

  loginHtml() {
    if (!this.signIn) return '';
    return '<p class="mg-rank-login">Đăng nhập để lưu điểm lên bảng. <button type="button" class="btn-3d-secondary" id="mgLoginBtn">Đăng Nhập</button></p>';
  }

  bindLogin(body) {
    body.querySelector('#mgLoginBtn')?.addEventListener('click', async () => {
      try { await this.signIn?.(); } catch (e) { /* authManager tự báo lỗi */ }
      if (!currentPlayer() || !this.container.contains(body)) return;
      body.className = 'mg-rank-note';
      body.textContent = 'Đang tải…';
      // Vừa đăng nhập: lưu điểm lượt này lên mây rồi tải lại bảng
      let best = this.score;
      if (this.score > 0) {
        try { best = (await submitGameScore(this.gameId, { score: this.score, wordsHit: this.pairs, bestCombo: this.bestCombo })).best; } catch (e) {}
      }
      this.loadRanking(best);
    });
  }
}

