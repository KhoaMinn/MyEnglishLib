// ==========================================================================
// MYENGLISHLIB - MÀN KẾT QUẢ MINI-GAME (COMPONENT DÙNG CHUNG)
// Một mẫu cho Mưa Từ, Ghép Cặp, Chơi Chung và game sau này (mockup đã duyệt 2026-11-29).
// Thứ tự cố định: nhãn → điểm (đếm lên rồi nảy) → đơn vị → dòng kỷ lục → số liệu → ô riêng
// của game (bảng xếp hạng / điểm hai người) → danh sách từ bị lỡ → nút.
// Khung, danh sách từ và hàng nút dùng chung với màn kết quả bài luyện (.rs-card, .rs-list,
// .rs-actions trong result-screen.js); phần đầu màn là .gr-* trong components.css.
//
//   gameResultHtml(opts)                  → PURE, chỉ dựng chuỗi HTML (test Node).
//   renderGameResult(container, opts)     → vẽ, gắn nút, trả { card, slot, setRecord, destroy }.
//
// Import được trong Node: countUp (motion.js) nạp lười trong renderGameResult.
// ==========================================================================

import { escapeHtml } from '../utils/sanitize.js';
import { wordListHtml, handleWordListClick } from './result-screen.js';

const MAX_SECONDARY = 2;

/**
 * @typedef {{ label: string, onClick?: Function }} GameResultAction
 * @typedef {{
 *   label?: string,                     nhãn nhỏ trên điểm ("Kết Thúc Lượt Chơi"); bỏ trống thì không vẽ
 *   score: number,
 *   unit?: string,                      "điểm", "điểm đội"
 *   record?: boolean | { text: string, isNew?: boolean },
 *                                       true = chỗ trống, điền sau bằng setRecord; object = điền sẵn
 *   stats?: { value: string|number, label: string }[],
 *   missed?: { title: string, note?: string, items: object[] } | null,
 *                                       items theo wordListHtml: { word, pos?, meaning, speakText? }
 *   primary?: GameResultAction,
 *   secondary?: GameResultAction[]      tối đa 2 (luật màn kết quả chung)
 *   animate?: boolean                   false = hiện điểm ngay, không đếm lên (vẽ lại cùng màn)
 * }} GameResultOptions
 */

/** Từ vựng (bản ghi trong file từ vựng) → một hàng của danh sách từ bị lỡ, giống màn kết quả bài luyện. */
export function missedWordItem(w = {}) {
  return {
    wordId: w.id,
    word: w.word || '',
    pos: w.part_of_speech?.vi || '',
    meaning: w.meaning_vi || '',
    speakText: w.word || ''
  };
}

/** @param {GameResultOptions} opts */
export function gameResultHtml(opts = {}) {
  const { label = '', score = 0, unit = 'điểm', record = false, stats = [], missed = null, primary = null } = opts;
  const secondary = (opts.secondary || []).filter(Boolean).slice(0, MAX_SECONDARY);
  const scoreNum = Math.max(0, Math.floor(Number(score) || 0));

  let recordHtml = '';
  if (record && typeof record === 'object') {
    recordHtml = `<div class="record-badge${record.isNew ? ' is-new' : ''}" data-gr="record">${escapeHtml(record.text)}</div>`;
  } else if (record) {
    recordHtml = '<div class="record-badge" data-gr="record" hidden></div>';
  }

  const statsHtml = stats.length
    ? `<p class="gr-stats">${stats.map(s => `<span><strong>${escapeHtml(String(s.value))}</strong>${escapeHtml(s.label)}</span>`).join('')}</p>`
    : '';

  const btn = (a, cls, i) => `<button type="button" class="${cls}" data-gr-action="${i}">${escapeHtml(a.label)}</button>`;
  const actionsHtml = (primary || secondary.length)
    ? '<div class="rs-actions">'
      + (primary ? btn(primary, 'btn-3d-primary', 0) : '')
      + (secondary.length
        ? `<div class="rs-secondary${secondary.length === 1 ? ' single' : ''}">${secondary.map((a, i) => btn(a, 'btn-3d-secondary', i + 1)).join('')}</div>`
        : '')
      + '</div>'
    : '';

  return '<div class="rs-card gr-card">'
    + (label ? `<p class="gr-label">${escapeHtml(label)}</p>` : '')
    + `<div class="gr-score" data-gr="score">${scoreNum}</div>`
    + (unit ? `<p class="gr-unit">${escapeHtml(unit)}</p>` : '')
    + recordHtml
    + statsHtml
    + '<div class="gr-slot" data-gr="slot"></div>'
    + (missed ? wordListHtml({ title: missed.title, note: missed.note, items: missed.items }) : '')
    + actionsHtml
    + '</div>';
}

/**
 * @param {HTMLElement} container
 * @param {GameResultOptions} opts
 * @returns {{ card: HTMLElement, slot: HTMLElement, setRecord(text: string, isNew?: boolean): void, destroy(): void }}
 */
export function renderGameResult(container, opts = {}) {
  container.innerHTML = gameResultHtml(opts);
  const card = container.querySelector('.gr-card');
  const actions = [opts.primary || null, ...(opts.secondary || []).filter(Boolean).slice(0, MAX_SECONDARY)];
  const items = opts.missed?.items || [];

  const scoreEl = card.querySelector('[data-gr="score"]');
  const scoreNum = Math.max(0, Math.floor(Number(opts.score) || 0));
  if (scoreNum > 0 && opts.animate !== false) {
    import('./motion.js')
      .then(({ countUp }) => countUp(scoreEl, scoreNum, { landClass: 'is-landed' }))
      .catch(() => {});
  }

  const onClick = (event) => {
    const btn = event.target?.closest?.('[data-gr-action]');
    if (btn && card.contains(btn)) {
      actions[Number(btn.dataset.grAction)]?.onClick?.();
      return;
    }
    handleWordListClick(card, event.target, items);
  };
  card.addEventListener('click', onClick);

  return {
    card,
    slot: card.querySelector('[data-gr="slot"]'),
    setRecord(text, isNew = false) {
      const el = card.querySelector('[data-gr="record"]');
      if (!el) return;
      el.hidden = false;
      el.className = `record-badge${isNew ? ' is-new' : ''}`;
      el.textContent = text;
    },
    destroy() {
      card.removeEventListener('click', onClick);
    }
  };
}
