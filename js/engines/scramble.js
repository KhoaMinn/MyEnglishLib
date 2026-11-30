// ==========================================================================
// MYENGLISHLIB - SENTENCE SCRAMBLE ENGINE (DUOLINGO STYLE)
// Interactive slot & bank sentence ordering logic.
// Chấm điểm / ghi nhận / kết thúc đi qua Practice Session (js/core/session/).
// ==========================================================================

import { audioPlayer } from '../shared/audio.js';
import { sfx } from '../shared/sfx.js';
import { escapeHtml } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { firstBatch, pickNextBatch, remainingInPool } from '../core/practice/next-batch.js';
import { createPracticeSession, restorePracticeSession } from '../core/session/practice-session.js';
import { storageRecorder } from '../core/session/storage-recorder.js';
import { tokenizeSentence, scrambleTokens } from '../core/session/scramble-questions.js';
import { renderResultScreen } from '../components/result-screen.js';
import { answerBurst } from '../components/particles.js';
import { withViewTransition, revealInView, scrollRunToTop } from '../components/motion.js';
import { autoAdvanceAfterCorrect } from '../components/auto-advance.js';

const KIND = 'scramble';
const ENGINE_STATE_VERSION = 2;
const MODES = ['mixed', 'vi_to_en', 'en_to_vi'];

// Biểu tượng trung tính thay cho avatar người dùng (engine không đọc auth).
const NEUTRAL_ICON_SVG = `
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
    <circle cx="12" cy="7" r="4"></circle>
  </svg>
`;

function isUsableWord(w) {
  return !!(w && w.example_en && w.example_vi && Number.isFinite(Number(w.id)));
}

/** count: number | 'all' → số câu thực tế (clamp theo pool). */
function resolveCount(count, poolSize) {
  if (count === 'all') return poolSize;
  return Math.min(parseInt(count, 10) || 10, poolSize);
}

/** Một câu hỏi JSON-safe, tự đủ dữ liệu để render (không nhúng cả word object). */
function buildQuestion(word, type) {
  const isViToEn = type === 'vi_to_en';
  const targetSentence = isViToEn ? word.example_en : word.example_vi;
  const tokens = scrambleTokens(tokenizeSentence(targetSentence).map((text, i) => ({ uid: `token-${i}`, text })));
  return {
    targetId: Number(word.id),
    type,
    example_en: String(word.example_en),
    example_vi: String(word.example_vi),
    level: word.level ?? '',
    cambridge_tier: word.cambridge_tier ?? '',
    topic: word.topic ?? '',
    tokens
  };
}

/** Dựng lại một "word" tối thiểu từ câu hỏi (khi không còn word thật trong bộ nhớ). */
function wordFromQuestion(q) {
  return {
    id: q.targetId,
    example_en: q.example_en,
    example_vi: q.example_vi,
    level: q.level,
    cambridge_tier: q.cambridge_tier,
    topic: q.topic
  };
}

function lookupWord(wordsById, id) {
  if (!wordsById) return undefined;
  if (typeof wordsById.get === 'function') return wordsById.get(id) ?? wordsById.get(String(id));
  return wordsById[id];
}

export class ScrambleEngine {
  constructor(containerElement, { onComplete = null, onReconfigure = null, onStateChange = null, recorder = storageRecorder } = {}) {
    this.container = containerElement;
    this.onComplete = onComplete;
    this.onReconfigure = onReconfigure;
    this.onStateChange = onStateChange;
    this.recorder = recorder;

    this.session = null;
    this.poolWords = [];     // pool gốc (đã lọc có câu ví dụ) — giữ trong bộ nhớ
    this.fallbackWords = [];

    // Trạng thái UI của câu hiện tại
    this.currentQuestion = null;
    this.bankTokens = []; // [{ uid, text }]
    this.traySlots = [];  // Fixed slots array: [uid | null, ...]
    this.selectedUids = [];
    this.isAnswered = false;
    this.isCorrect = false;
    this._currentDraggedUid = null;
    this._touchGhost = null;
    this._resultScreen = null; // handle { destroy() } của màn kết quả chung
  }

  // ------------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------------

  start({ words = [], count = 10, mode = 'mixed', fallbackWords = [], meta = {} } = {}) {
    this.poolWords = (Array.isArray(words) ? words : []).filter(isUsableWord);
    this.fallbackWords = Array.isArray(fallbackWords) ? fallbackWords.filter(Boolean) : [];
    const safeMode = MODES.includes(mode) ? mode : 'mixed';
    const first = firstBatch(this.poolWords, count, shuffle);
    const questions = this._buildQuestions(first.targets, safeMode);

    this._beginSession(questions, {
      meta: { mode: safeMode, ...(meta || {}) },
      config: {
        mode: safeMode,
        count: count === 'all' ? 'all' : (parseInt(count, 10) || 10),
        poolIds: this.poolWords.map(w => Number(w.id)),
        fallbackIds: this.fallbackWords.map(w => Number(w.id)).filter(Number.isFinite),
        doneIds: first.doneIds
      }
    });
  }

  getState() {
    if (!this.session) return null;
    const cur = this.session.current();
    const view = { index: cur.index, traySlots: [...this.traySlots] };
    return { v: ENGINE_STATE_VERSION, kind: KIND, session: this.session.getState(), view };
  }

  restore(state, { wordsById } = {}) {
    if (!state || state.v !== ENGINE_STATE_VERSION || state.kind !== KIND || !state.session) return false;
    const session = restorePracticeSession(state.session, { recorder: this.recorder });
    if (!session || session.kind !== KIND) return false;

    const config = session.config || {};
    const rehydrate = (ids) => (Array.isArray(ids) ? ids : [])
      .map(id => lookupWord(wordsById, id))
      .filter(Boolean);
    this.poolWords = rehydrate(config.poolIds).filter(isUsableWord);
    this.fallbackWords = rehydrate(config.fallbackIds);
    if (this.poolWords.length === 0) {
      // Không có wordsById: dựng tạm pool từ chính các câu hỏi để Làm lại vẫn chạy.
      const st = session.getState();
      this.poolWords = (st.questions || []).map(wordFromQuestion);
    }

    this.session = session;

    if (session.isFinished()) {
      this.renderCompletionScreen(session.finish(), { celebrate: false });
      return true;
    }

    if (session.current().total === 0) {
      this.renderEmptyState();
      return true;
    }

    const view = state.view && state.view.index === session.current().index ? state.view : null;
    this._loadCurrent({ isRestoring: true, view });
    return true;
  }

  // ------------------------------------------------------------------------
  // Session lifecycle
  // ------------------------------------------------------------------------

  _buildQuestions(targets, mode) {
    return targets.map((word, idx) => {
      const type = mode === 'mixed' ? (idx % 2 === 0 ? 'vi_to_en' : 'en_to_vi') : mode;
      return buildQuestion(word, type);
    });
  }

  _beginSession(questions, { meta, config }) {
    this._destroyResultScreen();
    this.session = createPracticeSession({ kind: KIND, questions, meta, config, recorder: this.recorder });
    if (questions.length === 0) {
      this.renderEmptyState();
      this.notifyStateChange();
      return;
    }
    this._loadCurrent();
    this.notifyStateChange();
  }

  /** Ôn lại câu sai: cùng hướng dịch, xáo lại token; pool gốc giữ nguyên trong config. */
  retryWrong() {
    if (!this.session) return;
    const wrong = this.session.wrongAnswers();
    if (wrong.length === 0) return;
    const poolById = new Map(this.poolWords.map(w => [Number(w.id), w]));
    const questions = wrong.map(({ question }) => {
      const word = poolById.get(question.targetId) || wordFromQuestion(question);
      return buildQuestion(word, question.type);
    });
    this._beginSession(questions, { meta: this.session.retryMeta(), config: this.session.config });
  }

  /** Làm lại: bài mới trên pool GỐC với số câu gốc. */
  restart() {
    if (!this.session) return;
    const config = this.session.config || {};
    const mode = MODES.includes(config.mode) ? config.mode : 'mixed';
    const next = pickNextBatch(this.poolWords, config.doneIds, config.count ?? 10, shuffle);
    this._beginSession(this._buildQuestions(next.targets, mode), { meta: this.session.restartMeta(), config: { ...config, doneIds: next.doneIds } });
  }

  notifyStateChange() {
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.getState());
    }
  }

  /** Nạp câu hiện tại của session vào UI (kể cả trạng thái đã trả lời / sắp xếp dở). */
  _loadCurrent({ isRestoring = false, view = null } = {}) {
    const cur = this.session.current();
    const q = cur.question;
    this.currentQuestion = q;
    this.bankTokens = Array.isArray(q.tokens) ? q.tokens : [];

    const answer = cur.answer;
    const slots = answer ? answer.payload?.slots : view?.traySlots;
    this.traySlots = this._sanitizeSlots(slots);
    this.selectedUids = this.traySlots.filter(Boolean);
    this.isAnswered = !!answer;
    this.isCorrect = !!answer?.correct;

    this.render();
    if (this.isAnswered) {
      this.renderFeedbackBar();
    }

    // Auto-speak if English source prompt
    if (q.type !== 'vi_to_en' && !isRestoring && !this.isAnswered) {
      audioPlayer.speakAuto(q.example_en);
    }
  }

  _sanitizeSlots(slots) {
    const empty = new Array(this.bankTokens.length).fill(null);
    if (!Array.isArray(slots) || slots.length !== this.bankTokens.length) return empty;
    const valid = new Set(this.bankTokens.map(t => t.uid));
    const seen = new Set();
    for (const uid of slots) {
      if (uid === null) continue;
      if (!valid.has(uid) || seen.has(uid)) return empty;
      seen.add(uid);
    }
    return [...slots];
  }

  _isTrayComplete() {
    return this.traySlots.length > 0 && this.traySlots.every(Boolean);
  }

  _removeTouchGhost() {
    if (this._touchGhost) {
      this._touchGhost.remove();
      this._touchGhost = null;
    }
  }

  /** Phần tử dưới điểm chạm — chỉ tính nếu nằm trong container của engine. */
  _elementAt(x, y) {
    const el = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
    return el && this.container.contains(el) ? el : null;
  }

  // ------------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------------

  renderEmptyState() {
    this.container.innerHTML = `
      <div class="scramble-wrapper" style="text-align: center; padding-top: 40px;">
        <div class="scramble-prompt-card" style="padding: 48px 32px;">
          <p style="font-size: 16px; color: var(--text-muted); margin-bottom: 24px;">
            Không có câu ví dụ nào để luyện trong phạm vi này.
          </p>
          <button class="btn-3d-secondary" id="btnReconfigScrambleCompletion">
            Thiết Lập Bài Mới
          </button>
        </div>
      </div>
    `;
    this.container.querySelector('#btnReconfigScrambleCompletion')?.addEventListener('click', () => {
      if (typeof this.onReconfigure === 'function') this.onReconfigure();
    });
  }

  render() {
    const q = this.currentQuestion;
    const isViToEn = q.type === 'vi_to_en';
    const { index, total } = this.session.current();

    const sourceSentence = isViToEn ? q.example_vi : q.example_en;
    const progressPercent = Math.round(((index + 1) / total) * 100);

    this.container.innerHTML = `
      <div class="scramble-wrapper">

        <!-- Header Progress Row -->
        <div class="scramble-progress-row">
          <span class="scramble-progress-count">
            Câu ${index + 1} / ${total}
          </span>
          <div class="progress-bar">
            <div class="progress-bar-fill" style="width: ${progressPercent}%"></div>
          </div>
          <span class="scramble-progress-percent">
            ${progressPercent}%
          </span>
        </div>

        <!-- Prompt Card -->
        <div class="scramble-prompt-card">
          <div class="scramble-mode-badge-row">
            <span class="badge-level ${escapeHtml(String(q.level)).toLowerCase()}">
              ${escapeHtml(q.cambridge_tier)} • ${escapeHtml(q.topic)}
            </span>
          </div>

          <div class="quiz-prompt-label">
            ${isViToEn ? 'Ghép các từ thành câu tiếng Anh có nghĩa như câu dưới' : 'Ghép các từ thành câu tiếng Việt có nghĩa như câu dưới'}
          </div>

          <div class="scramble-bubble-container">
            <div class="scramble-avatar-circle" aria-hidden="true">
              <div class="scramble-avatar-fallback">
                ${NEUTRAL_ICON_SVG}
              </div>
            </div>

            <div class="scramble-speech-bubble">
              <div class="scramble-source-sentence">${escapeHtml(sourceSentence)}</div>
            </div>
          </div>
        </div>

        <!-- Answer Tray (Ngăn chứa từ đã chọn với các slot sinh sẵn) -->
        <div class="scramble-answer-tray" id="scrambleAnswerTray">
          ${this.traySlots.map((uid, i) => {
            const token = uid ? this.bankTokens.find(t => t.uid === uid) : null;
            if (token) {
              return `
                <div class="scramble-slot is-filled" data-slot-index="${i}">
                  <button class="word-chip" draggable="true" data-uid="${escapeHtml(token.uid)}" title="${escapeHtml(token.text)}">${escapeHtml(token.text)}</button>
                </div>
              `;
            } else {
              return `
                <div class="scramble-slot is-empty" data-slot-index="${i}"></div>
              `;
            }
          }).join('')}
        </div>

        <!-- Word Bank (Ngân hàng từ bên dưới) -->
        <div class="scramble-word-bank" id="scrambleWordBank">
          ${this.bankTokens.map(token => {
            const isUsed = this.selectedUids.includes(token.uid);
            return `
              <button class="word-chip ${isUsed ? 'is-used' : ''}" draggable="${!isUsed}" data-uid="${escapeHtml(token.uid)}">
                ${escapeHtml(token.text)}
              </button>
            `;
          }).join('')}
        </div>

        <!-- Action Section (Centered) -->
        <div class="scramble-action-bar" id="scrambleActionBar">
          <div class="scramble-action-content">
            <div class="scramble-feedback-info" id="scrambleFeedbackInfo" style="display: none;">
              <div class="scramble-feedback-icon" id="scrambleFeedbackIcon">
                <!-- Injected on check -->
              </div>
              <div class="scramble-feedback-text" id="scrambleFeedbackText">
                <!-- Injected on check -->
              </div>
            </div>

            <button class="btn-duo-check" id="btnCheckAnswer" ${this._isTrayComplete() ? '' : 'disabled'}>
              Kiểm Tra
            </button>
          </div>
        </div>

      </div>
    `;

    this.bindEvents();
  }

  setChipAtSlot(uid, slotIndex) {
    if (this.isAnswered) return;
    if (slotIndex < 0 || slotIndex >= this.traySlots.length) return;

    const fromIdx = this.traySlots.indexOf(uid);
    if (fromIdx !== -1) {
      this.traySlots[fromIdx] = null;
    }
    this.traySlots[slotIndex] = uid;
    sfx.key();
    this.updateTrayAndBank(uid);
  }

  swapChipsAtSlots(slotIndexA, slotIndexB) {
    if (this.isAnswered) return;
    if (slotIndexA < 0 || slotIndexA >= this.traySlots.length ||
        slotIndexB < 0 || slotIndexB >= this.traySlots.length) return;

    const temp = this.traySlots[slotIndexA];
    this.traySlots[slotIndexA] = this.traySlots[slotIndexB];
    this.traySlots[slotIndexB] = temp;
    sfx.key();
    this.updateTrayAndBank(this.traySlots[slotIndexB]);
  }

  insertChipAtSlot(uid, targetIndex) {
    if (this.isAnswered) return;
    if (targetIndex < 0 || targetIndex >= this.traySlots.length) return;

    if (this.traySlots[targetIndex] === null) {
      this.setChipAtSlot(uid, targetIndex);
      return;
    }

    const fromIdx = this.traySlots.indexOf(uid);
    if (fromIdx !== -1) {
      this.traySlots[fromIdx] = null;
    }

    // Find nearest empty slot to right (preferred) or left
    let emptyIndex = -1;
    for (let i = targetIndex + 1; i < this.traySlots.length; i++) {
      if (this.traySlots[i] === null) {
        emptyIndex = i;
        break;
      }
    }
    if (emptyIndex === -1) {
      for (let i = targetIndex - 1; i >= 0; i--) {
        if (this.traySlots[i] === null) {
          emptyIndex = i;
          break;
        }
      }
    }

    if (emptyIndex !== -1) {
      if (emptyIndex > targetIndex) {
        for (let i = emptyIndex; i > targetIndex; i--) {
          this.traySlots[i] = this.traySlots[i - 1];
        }
      } else {
        for (let i = emptyIndex; i < targetIndex; i++) {
          this.traySlots[i] = this.traySlots[i + 1];
        }
      }
    } else {
      if (fromIdx !== -1) {
        this.traySlots[fromIdx] = this.traySlots[targetIndex];
      }
    }

    this.traySlots[targetIndex] = uid;
    sfx.key();
    this.updateTrayAndBank(uid);
  }

  removeChipFromSlot(slotIndex) {
    if (this.isAnswered) return;
    if (slotIndex >= 0 && slotIndex < this.traySlots.length) {
      this.traySlots[slotIndex] = null;
      sfx.key();
      this.updateTrayAndBank();
    }
  }

  removeChipFromTray(uid) {
    if (this.isAnswered) return;
    const idx = this.traySlots.indexOf(uid);
    if (idx !== -1) {
      this.removeChipFromSlot(idx);
    }
  }

  _clearGhostAnimations(trayEl) {
    if (!trayEl) return;
    trayEl.querySelectorAll('.word-chip.ghost-pushed').forEach(ch => {
      ch.classList.remove('ghost-pushed');
      ch.style.transform = '';
      ch.style.opacity = '';
    });
    trayEl.querySelectorAll('.scramble-slot').forEach(s => {
      s.classList.remove('slot-drag-target', 'ghost-target-open');
    });
  }

  _findClosestSlot(trayEl, px, py) {
    if (!trayEl) return null;
    const slots = Array.from(trayEl.querySelectorAll('.scramble-slot'));
    let bestSlot = null;
    let bestDist = Infinity;
    for (const slot of slots) {
      const r = slot.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dist = Math.hypot(px - cx, py - cy);
      if (dist < bestDist) {
        bestDist = dist;
        bestSlot = slot;
      }
    }
    return bestDist < 120 ? bestSlot : null;
  }

  _updateGhostAnimation(trayEl, draggedUid, targetSlotEl) {
    this._clearGhostAnimations(trayEl);
    if (!trayEl || !targetSlotEl || !draggedUid) return;

    const targetIdx = parseInt(targetSlotEl.dataset.slotIndex, 10);
    if (isNaN(targetIdx) || targetIdx < 0 || targetIdx >= this.traySlots.length) return;

    const currentUidAtTarget = this.traySlots[targetIdx];
    const fromIdx = this.traySlots.indexOf(draggedUid);

    // Case 1: Empty slot
    if (!currentUidAtTarget) {
      targetSlotEl.classList.add('slot-drag-target');
      return;
    }

    // Case 2: Hovering over the slot it already occupies
    if (currentUidAtTarget === draggedUid) {
      return;
    }

    // Case 3: Occupied slot - SWAP (if dragged from within tray)
    if (fromIdx !== -1) {
      const fromSlotEl = trayEl.querySelector(`.scramble-slot[data-slot-index="${fromIdx}"]`);
      const targetChip = targetSlotEl.querySelector('.word-chip');
      if (fromSlotEl && targetChip) {
        const fromRect = fromSlotEl.getBoundingClientRect();
        const targetRect = targetSlotEl.getBoundingClientRect();
        const dx = fromRect.left - targetRect.left;
        const dy = fromRect.top - targetRect.top;

        targetChip.classList.add('ghost-pushed');
        targetChip.style.transform = `translate(${dx}px, ${dy}px)`;
        targetSlotEl.classList.add('ghost-target-open');
        fromSlotEl.classList.add('slot-drag-target');
      }
      return;
    }

    // Case 4: Occupied slot - INSERT / SHIFT (if dragged from Bank)
    let emptyIdx = -1;
    for (let i = targetIdx + 1; i < this.traySlots.length; i++) {
      if (this.traySlots[i] === null) {
        emptyIdx = i;
        break;
      }
    }
    if (emptyIdx === -1) {
      for (let i = targetIdx - 1; i >= 0; i--) {
        if (this.traySlots[i] === null) {
          emptyIdx = i;
          break;
        }
      }
    }

    if (emptyIdx !== -1) {
      targetSlotEl.classList.add('ghost-target-open');

      if (emptyIdx > targetIdx) {
        for (let i = targetIdx; i < emptyIdx; i++) {
          const curSlot = trayEl.querySelector(`.scramble-slot[data-slot-index="${i}"]`);
          const nextSlot = trayEl.querySelector(`.scramble-slot[data-slot-index="${i + 1}"]`);
          const chip = curSlot?.querySelector('.word-chip');
          if (chip && curSlot && nextSlot) {
            const curRect = curSlot.getBoundingClientRect();
            const nextRect = nextSlot.getBoundingClientRect();
            const dx = nextRect.left - curRect.left;
            const dy = nextRect.top - curRect.top;
            chip.classList.add('ghost-pushed');
            chip.style.transform = `translate(${dx}px, ${dy}px)`;
          }
        }
      } else {
        for (let i = targetIdx; i > emptyIdx; i--) {
          const curSlot = trayEl.querySelector(`.scramble-slot[data-slot-index="${i}"]`);
          const prevSlot = trayEl.querySelector(`.scramble-slot[data-slot-index="${i - 1}"]`);
          const chip = curSlot?.querySelector('.word-chip');
          if (chip && curSlot && prevSlot) {
            const curRect = curSlot.getBoundingClientRect();
            const prevRect = prevSlot.getBoundingClientRect();
            const dx = prevRect.left - curRect.left;
            const dy = prevRect.top - curRect.top;
            chip.classList.add('ghost-pushed');
            chip.style.transform = `translate(${dx}px, ${dy}px)`;
          }
        }
      }
    } else {
      targetSlotEl.classList.add('slot-drag-target');
    }
  }

  _handleSlotDrop(draggedUid, targetSlotEl) {
    if (!targetSlotEl || !draggedUid) return false;
    const targetIdx = parseInt(targetSlotEl.dataset.slotIndex, 10);
    if (isNaN(targetIdx) || targetIdx < 0 || targetIdx >= this.traySlots.length) return false;

    const currentUidAtTarget = this.traySlots[targetIdx];
    const fromIdx = this.traySlots.indexOf(draggedUid);

    if (!currentUidAtTarget) {
      this.setChipAtSlot(draggedUid, targetIdx);
      return true;
    } else if (currentUidAtTarget === draggedUid) {
      this.updateTrayAndBank();
      return true;
    } else if (fromIdx !== -1) {
      this.swapChipsAtSlots(fromIdx, targetIdx);
      return true;
    } else {
      this.insertChipAtSlot(draggedUid, targetIdx);
      return true;
    }
  }

  bindTouchDrag(chip, isTray) {
    if (chip._hasTouchDrag) return;
    chip._hasTouchDrag = true;

    let touchStartX = 0;
    let touchStartY = 0;
    let isDragging = false;
    let ghostEl = null;

    const onTouchStart = (e) => {
      if (this.isAnswered) return;
      if (!isTray && this.selectedUids.includes(chip.dataset.uid)) return;
      const touch = e.touches[0];
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      isDragging = false;
      this._currentDraggedUid = chip.dataset.uid;
      chip.setAttribute('draggable', 'false');
    };

    const onTouchMove = (e) => {
      if (this.isAnswered) return;
      if (!isTray && this.selectedUids.includes(chip.dataset.uid)) return;
      const touch = e.touches[0];
      const dx = touch.clientX - touchStartX;
      const dy = touch.clientY - touchStartY;

      if (!isDragging && Math.hypot(dx, dy) > 8) {
        isDragging = true;
        this._removeTouchGhost();
        ghostEl = chip.cloneNode(true);
        ghostEl.classList.add('touch-drag-ghost');
        document.body.appendChild(ghostEl); // ghost của chính engine (position: fixed)
        this._touchGhost = ghostEl;
        chip.classList.add('is-dragging');
      }

      if (isDragging && ghostEl) {
        if (e.cancelable) e.preventDefault();
        ghostEl.style.left = `${touch.clientX}px`;
        ghostEl.style.top = `${touch.clientY}px`;

        const elemUnder = this._elementAt(touch.clientX, touch.clientY);
        this.container.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        const targetTray = elemUnder?.closest('#scrambleAnswerTray');
        const targetBank = elemUnder?.closest('#scrambleWordBank');

        if (targetTray) {
          const slotUnder = elemUnder?.closest('.scramble-slot') || this._findClosestSlot(targetTray, touch.clientX, touch.clientY);
          this._updateGhostAnimation(targetTray, chip.dataset.uid, slotUnder);
        } else {
          const answerTray = this.container.querySelector('#scrambleAnswerTray');
          if (answerTray) {
            this._clearGhostAnimations(answerTray);
          }
          if (targetBank && isTray) {
            targetBank.classList.add('drag-over');
          }
        }
      }
    };

    const onTouchEnd = (e) => {
      if (!isTray) {
        chip.setAttribute('draggable', !this.selectedUids.includes(chip.dataset.uid));
      } else {
        chip.setAttribute('draggable', 'true');
      }

      if (isDragging) {
        this._removeTouchGhost();
        ghostEl = null;
        chip.classList.remove('is-dragging');

        const touch = e.changedTouches ? e.changedTouches[0] : null;
        if (touch) {
          const elemUnder = this._elementAt(touch.clientX, touch.clientY);
          this.container.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));

          const targetTray = elemUnder?.closest('#scrambleAnswerTray');
          const targetBank = elemUnder?.closest('#scrambleWordBank');
          const draggedUid = chip.dataset.uid;

          if (targetTray) {
            const slotUnder = elemUnder?.closest('.scramble-slot') || this._findClosestSlot(targetTray, touch.clientX, touch.clientY);
            this._clearGhostAnimations(targetTray);
            if (slotUnder && this._handleSlotDrop(draggedUid, slotUnder)) {
              // Handled by slot drop
            } else {
              const firstEmpty = this.traySlots.findIndex(u => u === null);
              if (firstEmpty !== -1) {
                this.setChipAtSlot(draggedUid, firstEmpty);
              }
            }
          } else if ((targetBank || !targetTray) && isTray) {
            this.removeChipFromTray(draggedUid);
          }
        }
        isDragging = false;
      }
      this._currentDraggedUid = null;
    };

    chip.addEventListener('touchstart', onTouchStart, { passive: true });
    chip.addEventListener('touchmove', onTouchMove, { passive: false });
    chip.addEventListener('touchend', onTouchEnd);
    chip.addEventListener('touchcancel', (e) => {
      this._removeTouchGhost();
      const answerTray = this.container.querySelector('#scrambleAnswerTray');
      this._clearGhostAnimations(answerTray);
      this._currentDraggedUid = null;
      onTouchEnd(e);
    });
  }

  bindChipInteractions() {
    const answerTray = this.container.querySelector('#scrambleAnswerTray');
    const wordBank = this.container.querySelector('#scrambleWordBank');

    // 1. Bank chips (click to fill first empty slot & drag to specific slot)
    if (wordBank) {
      wordBank.querySelectorAll('.word-chip').forEach(chip => {
        const uid = chip.dataset.uid;
        chip.setAttribute('draggable', !this.selectedUids.includes(uid));

        chip.onclick = () => {
          if (this.isAnswered || this.selectedUids.includes(uid)) return;
          const firstEmpty = this.traySlots.findIndex(u => u === null);
          if (firstEmpty !== -1) {
            this.setChipAtSlot(uid, firstEmpty);
          }
        };

        chip.ondragstart = (e) => {
          if (this.isAnswered || this.selectedUids.includes(uid)) {
            e.preventDefault();
            return;
          }
          this._currentDraggedUid = uid;
          this._removeTouchGhost();
          e.dataTransfer.setData('text/plain', uid);
          e.dataTransfer.setData('source', 'bank');
          e.dataTransfer.effectAllowed = 'move';
          setTimeout(() => {
            chip.classList.add('is-dragging');
          }, 0);
        };

        chip.ondragend = () => {
          chip.classList.remove('is-dragging');
          this._currentDraggedUid = null;
          this._removeTouchGhost();
          this._clearGhostAnimations(answerTray);
          this.container.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        };

        this.bindTouchDrag(chip, false);
      });
    }

    // 2. Tray chips (click to vacate slot & drag to reorder / swap / remove)
    if (answerTray) {
      answerTray.querySelectorAll('.word-chip').forEach(chip => {
        const uid = chip.dataset.uid;
        chip.setAttribute('draggable', 'true');

        chip.onclick = () => {
          if (this.isAnswered) return;
          const slotEl = chip.closest('.scramble-slot');
          const slotIndex = slotEl ? parseInt(slotEl.dataset.slotIndex, 10) : -1;
          if (slotIndex !== -1) {
            this.removeChipFromSlot(slotIndex);
          } else {
            this.removeChipFromTray(uid);
          }
        };

        chip.ondragstart = (e) => {
          if (this.isAnswered) {
            e.preventDefault();
            return;
          }
          this._currentDraggedUid = uid;
          this._removeTouchGhost();
          e.dataTransfer.setData('text/plain', uid);
          e.dataTransfer.setData('source', 'tray');
          e.dataTransfer.effectAllowed = 'move';
          setTimeout(() => {
            chip.classList.add('is-dragging');
          }, 0);
        };

        chip.ondragend = () => {
          chip.classList.remove('is-dragging');
          this._currentDraggedUid = null;
          this._removeTouchGhost();
          this._clearGhostAnimations(answerTray);
          this.container.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        };

        this.bindTouchDrag(chip, true);
      });

      // Tray slots mouse drag-over & drop
      answerTray.querySelectorAll('.scramble-slot').forEach(slot => {
        slot.ondragover = (e) => {
          if (this.isAnswered) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          const draggedUid = this._currentDraggedUid || e.dataTransfer.getData('text/plain');
          if (draggedUid) {
            this._updateGhostAnimation(answerTray, draggedUid, slot);
          }
        };

        slot.ondrop = (e) => {
          if (this.isAnswered) return;
          e.preventDefault();
          e.stopPropagation();
          const draggedUid = e.dataTransfer.getData('text/plain') || this._currentDraggedUid;
          this._clearGhostAnimations(answerTray);
          if (draggedUid) {
            this._handleSlotDrop(draggedUid, slot);
          }
        };
      });

      // Tray level dropzone
      answerTray.ondragover = (e) => {
        if (this.isAnswered) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const draggedUid = this._currentDraggedUid || e.dataTransfer.getData('text/plain');
        if (draggedUid) {
          const slot = e.target.closest('.scramble-slot') || this._findClosestSlot(answerTray, e.clientX, e.clientY);
          this._updateGhostAnimation(answerTray, draggedUid, slot);
        }
      };

      answerTray.ondragleave = (e) => {
        if (!answerTray.contains(e.relatedTarget)) {
          this._clearGhostAnimations(answerTray);
        }
      };

      answerTray.ondrop = (e) => {
        if (this.isAnswered) return;
        e.preventDefault();
        const draggedUid = e.dataTransfer.getData('text/plain') || this._currentDraggedUid;
        this._clearGhostAnimations(answerTray);
        if (draggedUid) {
          const slot = e.target.closest('.scramble-slot') || this._findClosestSlot(answerTray, e.clientX, e.clientY);
          if (slot && this._handleSlotDrop(draggedUid, slot)) {
            // Handled
          } else {
            const firstEmpty = this.traySlots.findIndex(u => u === null);
            if (firstEmpty !== -1) {
              this.setChipAtSlot(draggedUid, firstEmpty);
            }
          }
        }
      };
    }

    // 3. Bank dropzone (drop from tray back to bank)
    if (wordBank) {
      wordBank.ondragover = (e) => {
        if (this.isAnswered) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        wordBank.classList.add('drag-over');
      };

      wordBank.ondragleave = (e) => {
        if (!wordBank.contains(e.relatedTarget)) {
          wordBank.classList.remove('drag-over');
        }
      };

      wordBank.ondrop = (e) => {
        if (this.isAnswered) return;
        e.preventDefault();
        wordBank.classList.remove('drag-over');
        const draggedUid = e.dataTransfer.getData('text/plain') || this._currentDraggedUid;
        const source = e.dataTransfer.getData('source') || (this.traySlots.includes(draggedUid) ? 'tray' : 'bank');
        if (source === 'tray' && draggedUid) {
          this.removeChipFromTray(draggedUid);
        }
      };
    }
  }

  bindEvents() {
    this.bindChipInteractions();

    // Check Answer Button
    const checkBtn = this.container.querySelector('#btnCheckAnswer');
    if (checkBtn) {
      checkBtn.addEventListener('click', () => {
        if (!this.isAnswered) {
          this.checkAnswer();
        } else {
          this.nextQuestion();
        }
      });
    }
  }

  updateTrayAndBank(newlyAddedUid = null) {
    this.selectedUids = this.traySlots.filter(Boolean);

    // Re-render only the tray and bank for instant, seamless responsiveness
    const answerTray = this.container.querySelector('#scrambleAnswerTray');
    if (answerTray) {
      this._clearGhostAnimations(answerTray);
      answerTray.innerHTML = this.traySlots.map((uid, i) => {
        const token = uid ? this.bankTokens.find(t => t.uid === uid) : null;
        if (token) {
          const isJustAdded = (uid === newlyAddedUid);
          return `
            <div class="scramble-slot is-filled" data-slot-index="${i}">
              <button class="word-chip ${isJustAdded ? 'chip-pop-in' : ''}" draggable="true" data-uid="${token.uid}" title="${escapeHtml(token.text)}">${escapeHtml(token.text)}</button>
            </div>
          `;
        } else {
          return `
            <div class="scramble-slot is-empty" data-slot-index="${i}"></div>
          `;
        }
      }).join('');
    }

    // Update used states in bank
    const wordBank = this.container.querySelector('#scrambleWordBank');
    if (wordBank) {
      wordBank.querySelectorAll('.word-chip').forEach(chip => {
        const uid = chip.dataset.uid;
        chip.classList.toggle('is-used', this.selectedUids.includes(uid));
      });
    }

    // Rebind clicks and drag & drop for both tray and bank
    this.bindChipInteractions();

    // Update Check Button disabled state
    const checkBtn = this.container.querySelector('#btnCheckAnswer');
    if (checkBtn) {
      const wasReady = !checkBtn.disabled;
      checkBtn.disabled = !this._isTrayComplete();
      // Khay vừa đủ: đưa nút Kiểm Tra lên trên bottom nav (điện thoại), không phải cuộn tìm
      if (!wasReady && !checkBtn.disabled && !this.isAnswered) revealInView(checkBtn);
    }

    this.notifyStateChange();
  }

  normalizeForComparison(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'“”]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  renderFeedbackBar() {
    const q = this.currentQuestion;
    const isViToEn = q.type === 'vi_to_en';
    const targetSentence = isViToEn ? q.example_en : q.example_vi;

    const actionBar = this.container.querySelector('#scrambleActionBar');
    const feedbackInfo = this.container.querySelector('#scrambleFeedbackInfo');
    const feedbackIcon = this.container.querySelector('#scrambleFeedbackIcon');
    const feedbackText = this.container.querySelector('#scrambleFeedbackText');
    const checkBtn = this.container.querySelector('#btnCheckAnswer');

    if (feedbackInfo) feedbackInfo.style.display = 'flex';

    if (this.isCorrect) {
      if (actionBar) {
        actionBar.classList.remove('is-incorrect');
        actionBar.classList.add('is-correct');
      }

      if (feedbackIcon) {
        feedbackIcon.innerHTML = `
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        `;
      }

      if (feedbackText) {
        feedbackText.innerHTML = `
          <h4>Tuyệt vời! Bạn đã ghép chính xác.</h4>
          <p>${escapeHtml(q.example_en)} — ${escapeHtml(q.example_vi)}</p>
        `;
      }

      if (checkBtn) {
        checkBtn.textContent = 'Tiếp Tục';
        checkBtn.className = 'btn-duo-check';
        checkBtn.disabled = false;
      }
    } else {
      if (actionBar) {
        actionBar.classList.remove('is-correct');
        actionBar.classList.add('is-incorrect');
      }

      if (feedbackIcon) {
        feedbackIcon.innerHTML = `
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        `;
      }

      if (feedbackText) {
        feedbackText.innerHTML = `
          <h4>Chưa chính xác!</h4>
          <p>Đáp án đúng: <strong>${escapeHtml(targetSentence)}</strong></p>
        `;
      }

      if (checkBtn) {
        checkBtn.textContent = 'Đã Hiểu, Tiếp Tục';
        checkBtn.className = 'btn-duo-check btn-danger';
        checkBtn.disabled = false;
      }
    }
  }

  checkAnswer() {
    // Chỉ chấm khi MỌI chip đã được đặt vào khay (không chấm đáp án dở dang).
    if (this.isAnswered || !this._isTrayComplete()) return;

    const q = this.currentQuestion;
    const isViToEn = q.type === 'vi_to_en';
    const targetSentence = isViToEn ? q.example_en : q.example_vi;

    // Assembled sentence string from slots in sequential order
    const assembledSentence = this.traySlots
      .map(uid => this.bankTokens.find(t => t.uid === uid)?.text || '')
      .join(' ');

    const correct = this.normalizeForComparison(assembledSentence) === this.normalizeForComparison(targetSentence);
    const details = correct ? { type: KIND } : { type: KIND, assembledSentence };
    const res = this.session.answer(correct, { slots: [...this.traySlots], assembled: assembledSentence }, details);

    this.isAnswered = true;
    this.isCorrect = res.correct;
    sfx.answer(this.isCorrect, this.session.streak());

    if (this.isCorrect) {
      // Speak English target sentence
      audioPlayer.speakAuto(q.example_en);
    } else {
      audioPlayer.speakAuto('Check the answer');
    }

    this.renderFeedbackBar();
    revealInView(this.container.querySelector('#btnCheckAnswer'));
    if (this.isCorrect) {
      answerBurst(this.container.querySelector('#scrambleAnswerTray'), this.session.streak());
      autoAdvanceAfterCorrect(this.container.querySelector('#btnCheckAnswer'), 'scramble', { sentence: q.example_en });
    }
    this.notifyStateChange();
  }

  nextQuestion() {
    // Theo session, không theo this.isAnswered: cờ đó chỉ đặt lại trong View Transition (frame sau),
    // nên chạm đúp / tự chuyển câu sẽ bỏ qua một câu hoặc vẽ câu cuối đè lên màn kết quả.
    if (!this.session || this.session.isFinished() || !this.session.current().answer) return;
    const { done } = this.session.next();
    if (done) {
      const result = this.session.finish();
      this.renderCompletionScreen(result);
      this.notifyStateChange();
      if (typeof this.onComplete === 'function') {
        this.onComplete(result);
      }
      return;
    }
    // _loadCurrent đặt lại khay/ngân hàng từ rồi mới lưu: cả hai chạy trong cùng một lần chuyển câu
    withViewTransition(() => {
      scrollRunToTop();
      this._loadCurrent();
      this.notifyStateChange();
    });
  }

  /** Màn kết quả dùng component chung (js/components/result-screen.js). */
  renderCompletionScreen(result, { celebrate = true } = {}) {
    const { score, total, wrong = [], isRetry, isCheckpoint, checkpoint } = result;
    const rawStage = this.session?.meta?.stageId;
    const stageId = rawStage === undefined || rawStage === null || rawStage === '' || !Number.isFinite(Number(rawStage))
      ? null
      : Number(rawStage);

    // Mỗi câu sai một dòng: câu đích đúng / câu đề (ngôn ngữ còn lại) / câu người học đã xếp.
    const wrongItems = wrong.map(({ question: q, payload }) => {
      const isViToEn = q.type === 'vi_to_en';
      return {
        wordId: q.targetId,
        word: isViToEn ? q.example_en : q.example_vi,
        pos: '',
        meaning: isViToEn ? q.example_vi : q.example_en,
        picked: String(payload?.assembled ?? ''),
        speakText: q.example_en
      };
    });

    this._destroyResultScreen();
    this._resultScreen = renderResultScreen(this.container, {
      kind: KIND,
      score,
      total,
      isCheckpoint: !!isCheckpoint,
      isRetry: !!isRetry,
      stageId,
      checkpoint: isCheckpoint && !isRetry && checkpoint ? checkpoint : null,
      wrongItems,
      restartCount: resolveCount(this.session?.config?.count ?? total, this.poolWords.length),
      remainingCount: Array.isArray(this.session?.config?.doneIds) ? remainingInPool(this.poolWords, this.session.config.doneIds) : undefined
    }, {
      retryWrong: () => this.retryWrong(),
      restart: () => this.restart(),
      reconfigure: () => {
        if (typeof this.onReconfigure === 'function') this.onReconfigure();
      }
    }, { celebrate });
  }

  _destroyResultScreen() {
    if (this._resultScreen && typeof this._resultScreen.destroy === 'function') {
      this._resultScreen.destroy();
    }
    this._resultScreen = null;
  }
}
