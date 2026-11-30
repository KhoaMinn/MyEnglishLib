// ==========================================================================
// MYENGLISHLIB - BẢNG XẾP HẠNG MINI-GAME (COMPONENT DÙNG CHUNG)
// Một mẫu cho mọi mini-game có điểm (Mưa Từ, Ghép Cặp, game sau này): huy chương top 3,
// avatar, hàng xen kẽ, hàng "của bạn" tách bằng nét đứt, mời đăng nhập, tải, trống, lỗi.
// Hàng nào hiện do scoreBoardView (js/core/game-score-board.js) quyết định. CSS: .sb-* trong
// components.css. Engine chỉ đặt chỗ, lưu điểm của mình rồi gọi load(best); không tự vẽ bảng.
//
//   const board = mountScoreBoard(el, { gameId, title: ['Ghép Cặp', 'Thẻ Loa'], stats, signIn });
//   board.load(best);
// ==========================================================================

import { scoreBoardView, scoreBoardTitle, SCORE_BOARD_LIMIT } from '../core/game-score-board.js';
import { fetchTopScores, fetchRankInfo, submitGameScore, currentPlayer } from '../core/game-scores.js';
import { escapeHtml } from '../utils/sanitize.js';
import { avatarHtml, bindAvatarFallback } from './avatar.js';

const LOADING_HTML = '<div class="skeleton-rows" aria-hidden="true"><span class="skeleton-shimmer"></span><span class="skeleton-shimmer"></span><span class="skeleton-shimmer"></span></div>';

function rowHtml(r) {
  const pos = `<span class="sb-pos${r.medal ? ` sb-medal-${r.medal}` : ''}${r.pos > 99 ? ' is-wide' : ''}">${r.pos}</span>`;
  return `<li class="sb-row${r.isMe ? ' is-me' : ''}">${pos}${avatarHtml(r.name, r.photoURL)}`
    + `<span class="sb-name">${escapeHtml(r.name)}${r.isMe ? ' <em>(bạn)</em>' : ''}</span>`
    + `<span class="sb-score">${r.score}</span></li>`;
}

/**
 * @param {HTMLElement} el  chỗ đặt bảng (một <section>/<div> trống trong khung kết quả)
 * @param {{ gameId: string, title: string[], limit?: number,
 *           stats?: {score:number, wordsHit:number, bestCombo:number},
 *           signIn?: () => Promise<unknown> }} opts
 *   title: tên game (+ chế độ), ví dụ ['Mưa Từ'] hoặc ['Ghép Cặp', 'Thẻ Loa'].
 *   stats: điểm lượt vừa chơi, để lưu lên mây khi người chơi đăng nhập ngay tại bảng.
 *   signIn: trang truyền vào (engine không import auth). Không có thì không hiện nút Đăng Nhập.
 * @returns {{ load(best:number): Promise<void>, destroy(): void }}
 */
export function mountScoreBoard(el, { gameId, title = [], limit = SCORE_BOARD_LIMIT, stats = null, signIn = null } = {}) {
  const t = scoreBoardTitle(...title);
  el.classList.add('sb');
  el.innerHTML = `<p class="sb-title">${escapeHtml(t.main)}${t.sub ? ` <span>· ${escapeHtml(t.sub)}</span>` : ''}</p>`
    + `<div class="sb-body" aria-live="polite">${LOADING_HTML}</div>`;
  const body = el.querySelector('.sb-body');
  let lastBest = 0;
  let gen = 0;
  let alive = true;

  const loginHtml = () => (signIn
    ? '<div class="sb-actions"><span>Đăng nhập để lưu điểm lên bảng.</span><button type="button" class="btn-3d-secondary sb-btn" data-sb="login">Đăng Nhập</button></div>'
    : '');

  async function load(best = lastBest) {
    lastBest = best;
    const my = ++gen;
    body.innerHTML = LOADING_HTML;
    const player = currentPlayer();
    try {
      const [top, rankInfo] = await Promise.all([
        fetchTopScores(gameId, limit),
        player && best > 0 ? fetchRankInfo(gameId, best) : Promise.resolve(null)
      ]);
      if (!alive || my !== gen) return;
      const v = scoreBoardView({ top, player, best, rankInfo, limit });
      let html = v.empty
        ? '<p class="sb-note">Chưa có ai trên bảng. Hãy là người đầu tiên!</p>'
        : `<ol class="sb-list">${v.rows.map(rowHtml).join('')}</ol>`;
      if (v.self) html += `<ol class="sb-list sb-self">${rowHtml(v.self)}</ol>`;
      if (v.showLogin) html += loginHtml();
      body.innerHTML = html;
      bindAvatarFallback(body);
    } catch (e) {
      if (!alive || my !== gen) return;
      console.warn(`[ScoreBoard:${gameId}] Không tải được bảng xếp hạng:`, e);
      body.innerHTML = '<p class="sb-note is-error">Chưa tải được bảng. Kiểm tra mạng rồi thử lại.</p>'
        + '<div class="sb-actions"><button type="button" class="btn-3d-secondary sb-btn" data-sb="retry">Thử Lại</button></div>'
        + (player ? '' : loginHtml());
    }
  }

  async function onLogin() {
    try { await signIn?.(); } catch (e) { /* authManager tự báo lỗi */ }
    if (!alive || !currentPlayer()) return;
    body.innerHTML = LOADING_HTML;
    // Vừa đăng nhập: lưu điểm lượt này lên mây (submitGameScore tự gộp với kỷ lục cũ) rồi tải lại
    let best = lastBest;
    if (stats && stats.score > 0) {
      try { best = (await submitGameScore(gameId, stats)).best; } catch (e) {
        console.warn(`[ScoreBoard:${gameId}] Không lưu được điểm:`, e);
      }
    }
    load(Math.max(best, lastBest));
  }

  const onClick = (e) => {
    const btn = e.target.closest('[data-sb]');
    if (!btn || !el.contains(btn)) return;
    if (btn.dataset.sb === 'retry') load(lastBest);
    else if (btn.dataset.sb === 'login') onLogin();
  };
  el.addEventListener('click', onClick);

  return {
    load,
    destroy() {
      alive = false;
      el.removeEventListener('click', onClick);
    }
  };
}
