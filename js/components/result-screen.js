// ==========================================================================
// MYENGLISHLIB - SHARED RESULT SCREEN
// Màn kết quả dùng chung cho quiz, fill-blank, scramble và luyện Sổ từ sai.
//
//   resultLayout(input)                         → PURE, không đụng DOM: quyết định
//                                                 mọi chữ, icon, tông màu và nút.
//   renderResultScreen(container, input, handlers) → vẽ vào container, gắn handler,
//                                                 trả về { destroy() }.
//
// Module này phải import được trong Node thuần (test): chỉ import module thuần ở
// top level; audio, âm hiệu ứng và pháo giấy được nạp lười bên trong renderResultScreen.
// ==========================================================================

import { CHECKPOINT_PASS_PERCENT, TOTAL_STAGES } from '../core/progress/policy.js';
import { escapeHtml } from '../utils/sanitize.js';
import { ICONS } from '../utils/icons.js';

const VISIBLE_ROWS = 5;
const MISTAKES_LINK = Object.freeze({ text: 'Sổ từ sai', href: 'mistakes.html' });
const HOME_HREF = 'index.html';

const homeLink = () => ({ id: 'home', label: 'Về Lộ Trình', type: 'href', href: HOME_HREF });
const handlerAction = (id, label, handler) => ({ id, label, type: 'handler', handler });
const hrefAction = (id, label, href) => ({ id, label, type: 'href', href });

/**
 * Quyết định toàn bộ nội dung màn kết quả.
 * `subtitle` là câu hoàn chỉnh dạng chữ thường; nếu có `subtitleLink`, chuỗi
 * `subtitleLink.text` (lần xuất hiện đầu tiên trong subtitle) được vẽ thành link.
 * @returns {{ tone, icon, title, scoreText, status, subtitle, subtitleLink,
 *   showList, listTitle, primary, secondary, link }}
 */
export function resultLayout(input = {}) {
  const kind = input.kind || 'quiz';
  const score = Number(input.score) || 0;
  const total = Number(input.total) || 0;
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;
  const wrongItems = Array.isArray(input.wrongItems) ? input.wrongItems : [];
  const K = wrongItems.length;
  const N = input.stageId == null ? null : Number(input.stageId);
  const checkpoint = input.checkpoint || null;
  const isCheckpoint = !!input.isCheckpoint;
  const isRetry = !!input.isRetry;
  const restartCount = Number(input.restartCount) || total;
  // Số từ của pool chưa hỏi (không truyền = không biết → "Làm N Câu Khác"); > 0 thì nút chính là làm tiếp phần còn lại
  const remaining = input.remainingCount == null ? null : Math.max(0, Number(input.remainingCount) || 0);
  const hasRemaining = !isCheckpoint && remaining != null && remaining > 0;

  const scoreText = { value: String(score), suffix: ` / ${total} đúng` };
  const listTitle = kind === 'scramble' ? 'Câu bạn xếp sai' : 'Từ bạn trả lời sai';
  // Scramble đếm theo câu ở nhãn nút; Sổ từ sai vẫn lưu theo từ nên câu "K từ đã vào Sổ từ sai" giữ nguyên.
  const unit = kind === 'scramble' ? 'câu' : 'từ';
  const unitTitle = kind === 'scramble' ? 'Câu' : 'Từ';   // nhãn nút: Hoa Đầu Mỗi Chữ (§1)

  // 1. Checkpoint đạt
  if (checkpoint && checkpoint.passed) {
    const isLast = N != null && N >= TOTAL_STAGES;
    let subtitle = isLast ? 'Bạn đã hoàn thành chặng cuối' : `Bạn có thể học tiếp Chặng ${N + 1}`;
    let subtitleLink = null;
    if (K > 0) {
      subtitle += ` · ${K} từ sai đã vào ${MISTAKES_LINK.text}`;
      subtitleLink = { ...MISTAKES_LINK };
    }
    const primary = isLast
      ? homeLink()
      : hrefAction('next-stage', `Sang Chặng ${N + 1}`, `flashcard.html?stage=${N + 1}`);
    const secondary = [
      K > 0 ? handlerAction('retry-wrong', `Ôn Lại ${K} ${unitTitle} Sai`, 'retryWrong') : null,
      handlerAction('reconfigure', 'Đổi Thiết Lập', 'reconfigure')
    ].filter(Boolean);
    return {
      tone: 'high', icon: 'check',
      title: `Vượt qua Checkpoint Chặng ${N}`,
      scoreText,
      status: { variant: 'pass', text: `Đạt · cần từ ${CHECKPOINT_PASS_PERCENT}%` },
      subtitle, subtitleLink,
      showList: K > 0, listTitle,
      primary, secondary,
      link: isLast ? null : homeLink()
    };
  }

  // 2. Checkpoint chưa đạt
  if (checkpoint && !checkpoint.passed) {
    return {
      tone: 'low', icon: 'retry',
      title: `Chưa qua Checkpoint Chặng ${N}`,
      scoreText,
      status: { variant: 'fail', text: `${percent}% · cần từ ${CHECKPOINT_PASS_PERCENT}%` },
      subtitle: `Ôn ${K} ${unit} sai rồi làm lại để qua Chặng ${N}`,
      subtitleLink: null,
      showList: true, listTitle,
      primary: handlerAction('retry-wrong', `Ôn Lại ${K} ${unitTitle} Sai`, 'retryWrong'),
      secondary: [
        handlerAction('restart', 'Làm Lại Checkpoint', 'restart'),
        hrefAction('stage-flashcards', `Học Thẻ Chặng ${N}`, `flashcard.html?stage=${N}`)
      ],
      link: homeLink()
    };
  }

  // 3 + 4. Luyện tập / lượt ôn / Sổ từ sai
  let tone, icon, title;
  if (percent >= 80) { tone = 'high'; icon = 'check'; title = 'Xuất sắc!'; }
  else if (percent >= 50) { tone = 'mid'; icon = 'check'; title = 'Làm tốt lắm!'; }
  else { tone = 'low'; icon = 'retry'; title = 'Cần ôn thêm một chút'; }

  const retryWrong = handlerAction('retry-wrong', `Ôn Lại ${K} ${unitTitle} Vừa Sai`, 'retryWrong');
  let subtitle, subtitleLink = null, primary, secondary;

  if (kind === 'mistakes') {
    const resolved = Number(input.resolvedCount) || 0;
    // remainingCount: số từ còn sai trong sổ sau lượt này (không truyền = không biết)
    const bankEmpty = K === 0 && input.remainingCount === 0;
    if (bankEmpty) {
      // Sổ đã trống: lượt mới / về sổ chỉ dẫn tới danh sách rỗng → mời học thẻ mới
      subtitle = resolved > 0 ? `Đã khắc phục ${resolved} từ · Sổ từ sai đã trống` : 'Sổ từ sai đã trống';
      primary = hrefAction('new-flashcards', 'Học Thẻ Mới', 'flashcard.html');
      secondary = [];
    } else {
      subtitle = resolved > 0
        ? `Đã khắc phục ${resolved} từ`
        : (K > 0 ? `${K} từ cần luyện thêm` : 'Không sai câu nào');
      const newRun = handlerAction('restart', 'Luyện Lượt Mới', 'restart');
      primary = K > 0 ? retryWrong : newRun;
      secondary = [
        K > 0 ? newRun : null,
        handlerAction('back-to-list', 'Về Sổ Từ Sai', 'backToList')
      ].filter(Boolean);
    }
  } else {
    if (K > 0) {
      subtitle = `${K} từ đã vào ${MISTAKES_LINK.text} · nhắc ôn lại vào ngày mai`;
      subtitleLink = { ...MISTAKES_LINK };
    } else {
      subtitle = 'Không sai câu nào';
    }
    if (isCheckpoint && isRetry) subtitle += ' · lượt ôn không tính Checkpoint';
    if (hasRemaining) subtitle += ` · còn ${remaining} ${unit} chưa làm`;
    const restartLabel = isCheckpoint ? 'Làm Lại Checkpoint'
      : hasRemaining ? `Làm Tiếp ${Math.min(restartCount, remaining)} Câu`
      : `Làm ${restartCount} Câu Khác`;
    const restart = handlerAction('restart', restartLabel, 'restart');
    const reconfigure = handlerAction('reconfigure', 'Đổi Thiết Lập', 'reconfigure');
    primary = K > 0 ? retryWrong : restart;
    secondary = K > 0
      ? [restart, reconfigure]
      : [reconfigure, hrefAction('new-flashcards', 'Học Thẻ Mới', 'flashcard.html')];
  }

  return {
    tone, icon, title, scoreText,
    status: null,
    subtitle, subtitleLink,
    showList: K > 0, listTitle,
    primary, secondary,
    link: homeLink()
  };
}

// --------------------------------------------------------------------------
// DOM
// --------------------------------------------------------------------------

// Đạt / làm tốt: dấu tích; chưa đạt (< 50%, trượt Checkpoint): mũi tên làm lại.
const ICON_SVG = {
  check: () => ICONS.checkCircle(44, 2.2),
  retry: () => ICONS.refresh(44, 2.2)
};

/**
 * Vừa làm xong: các khối hiện lần lượt (CSS .rs-enter), điểm đếm lên rồi "đáp" xuống,
 * xong thì tông "high" bắn pháo giấy hai góc + kèn, còn lại là hợp âm kết quả.
 * Trả về stop(): màn kết quả bị thay (bấm "Ôn lại" ngay) thì không bắn nữa và gỡ pháo giấy đang rơi.
 */
function celebrateResult(card, high) {
  card.classList.add('rs-enter');
  const num = card.querySelector('.rs-score-num');
  let stopped = false;
  let stopConfetti = null;
  Promise.all([import('../shared/sfx.js'), import('./motion.js'), high ? import('./confetti.js') : null])
    .then(([{ sfx }, { countUp }, confetti]) => {
      if (stopped) return;
      if (!high) sfx.result();
      const finish = () => {
        if (!high || stopped) return;
        sfx.fanfare();
        stopConfetti = confetti?.celebrate() || null;
      };
      if (num) countUp(num, num.textContent, { landClass: 'is-landed', onDone: finish });
      else finish();
    })
    .catch((err) => console.warn('Result screen celebrate error:', err));
  return () => {
    stopped = true;
    if (typeof stopConfetti === 'function') stopConfetti();
  };
}

function subtitleHtml(layout) {
  const text = layout.subtitle || '';
  const link = layout.subtitleLink;
  const at = link ? text.indexOf(link.text) : -1;
  if (at < 0) return escapeHtml(text);
  return escapeHtml(text.slice(0, at))
    + `<a href="${escapeHtml(link.href)}">${escapeHtml(link.text)}</a>`
    + escapeHtml(text.slice(at + link.text.length));
}

function rowHtml(item, index, pickedLabel) {
  const pos = item.pos ? ` <span class="rs-pos" title="${escapeHtml(item.pos)}">${escapeHtml(item.pos)}</span>` : '';
  const speak = item.speakText
    ? ` <button type="button" class="rs-speak" data-rs-speak="${index}" aria-label="Nghe phát âm">${ICONS.speakerSmall(16, 2.2)}</button>`
    : '';
  const picked = item.picked
    ? `<span class="rs-picked">${pickedLabel}<s>${escapeHtml(item.picked)}</s></span>`
    : '';
  const hidden = index >= VISIBLE_ROWS ? ' hidden' : '';
  return `<div class="rs-row"${hidden}>`
    + `<span class="rs-word">${escapeHtml(item.word)}${pos}${speak}</span>`
    + picked
    + `<span class="rs-meaning">${escapeHtml(item.meaning)}</span>`
    + `</div>`;
}

/**
 * Danh sách từ dùng chung: màn kết quả bài luyện (từ sai) và màn kết quả mini-game (từ bị lỡ).
 * Hàng nền xen kẽ: từ + từ loại + nút loa, nghĩa bên dưới, lựa chọn sai (nếu có) bên phải;
 * quá VISIBLE_ROWS hàng thì ẩn bớt sau nút "Xem Thêm N Từ". Bấm loa / Xem Thêm: handleWordListClick.
 * @param {{ title: string, note?: string, items: object[], pickedLabel?: string, unit?: string }} opts
 *   items: { word, pos?, meaning, picked?, speakText? }; note: chữ xám cạnh tiêu đề.
 */
/** Nhãn nút Hoa Đầu Mỗi Chữ (§1): "từ" → "Từ". */
const titleWord = (t) => String(t).replace(/(^|\s)(\S)/g, (m, sp, c) => sp + c.toUpperCase());

export function wordListHtml({ title, note = '', items = [], pickedLabel = 'Bạn chọn', unit = 'từ' } = {}) {
  if (!Array.isArray(items) || items.length === 0) return '';
  const extra = items.length - VISIBLE_ROWS;
  return '<div class="rs-list">'
    + `<p class="rs-list-title">${escapeHtml(title)}${note ? ` <span>${escapeHtml(note)}</span>` : ''}</p>`
    + items.map((it, i) => rowHtml(it || {}, i, pickedLabel)).join('')
    + (extra > 0 ? `<button type="button" class="rs-more">Xem Thêm ${extra} ${escapeHtml(titleWord(unit))}</button>` : '')
    + '</div>';
}

/**
 * Xử lý bấm trong danh sách từ (loa, Xem thêm). Trả về true nếu đã xử lý.
 * @param {Element} root  phần tử chứa danh sách
 * @param {EventTarget} target  event.target
 * @param {object[]} items  cùng mảng đã đưa vào wordListHtml
 */
export function handleWordListClick(root, target, items) {
  if (!target || typeof target.closest !== 'function') return false;
  const speakBtn = target.closest('[data-rs-speak]');
  if (speakBtn && root.contains(speakBtn)) {
    const item = items[Number(speakBtn.getAttribute('data-rs-speak'))];
    if (item && item.speakText) {
      import('../shared/audio.js')
        .then(({ audioPlayer }) => audioPlayer.speak(item.speakText))
        .catch((err) => console.warn('Word list audio error:', err));
    }
    return true;
  }
  const moreBtn = target.closest('.rs-more');
  if (moreBtn && root.contains(moreBtn)) {
    root.querySelectorAll('.rs-row[hidden]').forEach((row) => { row.hidden = false; });
    moreBtn.remove();
    return true;
  }
  return false;
}

function actionHtml(action, className) {
  if (action.type === 'href') {
    return `<a class="${className}" href="${escapeHtml(action.href)}" data-rs-id="${escapeHtml(action.id)}">${escapeHtml(action.label)}</a>`;
  }
  return `<button type="button" class="${className}" data-rs-action="${escapeHtml(action.handler)}" data-rs-id="${escapeHtml(action.id)}">${escapeHtml(action.label)}</button>`;
}

/**
 * Vẽ màn kết quả vào `container`.
 * @param {HTMLElement} container
 * @param {object} input   xem resultLayout
 * @param {{ retryWrong?, restart?, reconfigure?, backToList? }} handlers
 *   Nút kiểu handler không có hàm tương ứng sẽ bị bỏ; nếu nút chính bị bỏ, nút phụ
 *   đầu tiên còn lại được đưa lên làm nút chính.
 * @returns {{ destroy(): void }}
 */
export function renderResultScreen(container, input = {}, handlers = {}, { celebrate = true } = {}) {
  const layout = resultLayout(input);
  const wrongItems = Array.isArray(input.wrongItems) ? input.wrongItems : [];
  const available = (a) => a && (a.type === 'href' || typeof handlers[a.handler] === 'function');

  const actions = [layout.primary, ...layout.secondary].filter(available);
  const primary = actions.shift() || null;
  const secondary = actions;
  const link = layout.link && (!primary || primary.href !== layout.link.href) ? layout.link : null;

  const pickedLabel = input.kind === 'scramble' ? 'Bạn xếp' : 'Bạn chọn';
  const perfect = !layout.status && wrongItems.length === 0;

  const listHtml = layout.showList
    ? wordListHtml({ title: layout.listTitle, items: wrongItems, pickedLabel, unit: input.kind === 'scramble' ? 'câu' : 'từ' })
    : '';

  const statusHtml = layout.status
    ? `<span class="rs-status ${layout.status.variant}">${escapeHtml(layout.status.text)}</span>`
    : '';
  const subHtml = perfect
    ? `<div class="rs-perfect">${subtitleHtml(layout)}</div>`
    : `<p class="rs-sub">${subtitleHtml(layout)}</p>`;

  container.innerHTML = `
    <div class="rs-card" data-rs-kind="${escapeHtml(input.kind || '')}">
      <div class="rs-icon ${layout.tone}" aria-hidden="true">${(ICON_SVG[layout.icon] || ICON_SVG.check)()}</div>
      <h2 class="rs-title">${escapeHtml(layout.title)}</h2>
      <p class="rs-score"><span class="rs-score-num">${escapeHtml(layout.scoreText.value)}</span><small>${escapeHtml(layout.scoreText.suffix)}</small></p>
      ${statusHtml}
      ${subHtml}
      ${listHtml}
      <div class="rs-actions">
        ${primary ? actionHtml(primary, 'btn-3d-primary') : ''}
        ${secondary.length ? `<div class="rs-secondary${secondary.length === 1 ? ' single' : ''}">${secondary.map(a => actionHtml(a, 'btn-3d-secondary')).join('')}</div>` : ''}
        ${link ? `<a class="rs-link" href="${escapeHtml(link.href)}" data-rs-id="${escapeHtml(link.id)}">${escapeHtml(link.label)}</a>` : ''}
      </div>
    </div>`;

  const card = container.querySelector('.rs-card');
  // Vừa làm xong (không phải khôi phục kết quả cũ): tông "high" (≥ 80% / qua Checkpoint)
  // → kèn + pháo giấy, còn lại → hợp âm kết quả. Âm tự im khi tắt "Âm Hiệu Ứng".
  const stopCelebrate = celebrate && card ? celebrateResult(card, layout.tone === 'high') : null;

  const onClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const actionBtn = target.closest('[data-rs-action]');
    if (actionBtn && card.contains(actionBtn)) {
      const fn = handlers[actionBtn.getAttribute('data-rs-action')];
      if (typeof fn === 'function') fn();
      return;
    }

    handleWordListClick(card, target, wrongItems);
  };

  card?.addEventListener('click', onClick);

  return {
    destroy() {
      if (stopCelebrate) stopCelebrate();
      if (!card) return;
      card.removeEventListener('click', onClick);
      if (card.parentNode === container) card.remove();
    }
  };
}
