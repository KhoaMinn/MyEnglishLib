// ==========================================================================
// MYENGLISHLIB - FILL IN THE BLANK ENGINE (4-CHOICE MULTIPLE CHOICE)
// Question building (blanking + distractors) lives in core/session/fill-blank-questions.js.
// Scoring / recording / finishing goes through the Practice Session.
// ==========================================================================

import { escapeHtml } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { firstBatch, pickNextBatch, remainingInPool } from '../core/practice/next-batch.js';
import { createPracticeSession, restorePracticeSession } from '../core/session/practice-session.js';
import { buildFillBlankQuestions, isBlankable } from '../core/session/fill-blank-questions.js';
import { storageRecorder } from '../core/session/storage-recorder.js';
import { renderResultScreen } from '../components/result-screen.js';
import { sfx } from '../shared/sfx.js';
import { answerBurst } from '../components/particles.js';
import { withViewTransition, revealInView, scrollRunToTop } from '../components/motion.js';
import { autoAdvanceAfterCorrect } from '../components/auto-advance.js';

const KIND = 'fill-blank';
const ENGINE_STATE_VERSION = 2;
const BLANK_HTML = '<span class="blank-slot" id="blankSlot">_______</span>';

/** Words that can become a fill-blank target (the example sentence contains the headword). */
function canBeTarget(w) {
  return !!(w && w.word && isBlankable(w));
}

/**
 * Session question shape of the current engine: options are `{id, text}` and
 * the answer is checked by `correctOptionId`. Older states (string options,
 * `targetAnswer`) fail this check and are not restored.
 */
function isCurrentQuestionShape(q) {
  return !!q
    && q.correctOptionId !== undefined && q.correctOptionId !== null
    && typeof q.answer === 'string'
    && typeof q.before === 'string'
    && typeof q.after === 'string'
    && q.item && typeof q.item === 'object'
    && Array.isArray(q.options) && q.options.length > 0
    && q.options.every(o => o && typeof o === 'object' && o.id !== undefined && typeof o.text === 'string')
    && q.options.some(o => o.id === q.correctOptionId);
}

/** The `{id, text}` option a rendered option button stands for (matched by option id). */
function optionForButton(q, btn) {
  const id = btn?.dataset?.optionId;
  return q.options.find(o => String(o.id) === id) || null;
}

/**
 * Feedback text: the sentence form that fills the blank, plus the base word when
 * it differs (e.g. "played" → từ gốc "play"), then the Vietnamese meaning.
 */
function answerWithBaseHtml(q) {
  const answer = String(q.answer || '');
  const base = String(q.item?.word || '');
  const meaning = escapeHtml(q.item?.meaning_vi || '');
  if (base && base.toLowerCase() !== answer.toLowerCase()) {
    return `<strong>${escapeHtml(answer)}</strong> (từ gốc: <strong>${escapeHtml(base)}</strong> – ${meaning})`;
  }
  return `<strong>${escapeHtml(answer)}</strong> (${meaning})`;
}

/** Resolve `count` ('all' | number | numeric string) against the available size. */
function resolveCount(count, available) {
  if (count === 'all') return available;
  return Math.min(parseInt(count, 10) || 10, available);
}

/** Slim, JSON-safe copy of the word fields the UI needs (keeps state small). */
function slimItem(w) {
  return {
    id: w.id,
    word: w.word,
    level: w.level,
    cambridge_tier: w.cambridge_tier,
    part_of_speech: w.part_of_speech
      ? { abbr: w.part_of_speech.abbr, vi: w.part_of_speech.vi }
      : null,
    meaning_vi: w.meaning_vi,
    example_en: w.example_en,
    example_vi: w.example_vi
  };
}

export class FillBlankEngine {
  constructor(containerElement, { onComplete = null, onReconfigure = null, onStateChange = null, recorder = storageRecorder } = {}) {
    this.container = containerElement;
    this.onComplete = onComplete;
    this.onReconfigure = onReconfigure;
    this.onStateChange = onStateChange;
    this.recorder = recorder;

    this.session = null;
    this.pool = [];          // ORIGINAL pool passed to start() (never overwritten by retry)
    this.fallbackWords = [];
    this.wordsById = new Map();
  }

  // ------------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------------

  start({ words = [], count = 10, mode = 'mixed', fallbackWords = [], meta = {} } = {}) {
    this.setPools(words, fallbackWords);
    const config = {
      mode,
      count: count === 'all' ? 'all' : (parseInt(count, 10) || 10),
      poolIds: this.pool.map(w => w.id),
      fallbackIds: this.fallbackWords.map(w => w.id)
    };
    const first = firstBatch(this.validPool(), config.count, shuffle);
    config.doneIds = first.doneIds;
    this.beginSession(first.targets, meta, config);
  }

  getState() {
    if (!this.session) return null;
    return {
      v: ENGINE_STATE_VERSION,
      kind: KIND,
      session: this.session.getState(),
      view: {}
    };
  }

  restore(state, { wordsById } = {}) {
    if (!state || state.v !== ENGINE_STATE_VERSION || state.kind !== KIND) return false;
    const session = restorePracticeSession(state.session, { recorder: this.recorder });
    if (!session || session.kind !== KIND || session.current().total === 0) return false;
    if (!session.getState().questions.every(isCurrentQuestionShape)) return false;

    const config = session.config || {};
    const lookup = (ids) => (Array.isArray(ids) && wordsById && typeof wordsById.get === 'function')
      ? ids.map(id => wordsById.get(id)).filter(Boolean)
      : [];
    this.setPools(lookup(config.poolIds), lookup(config.fallbackIds));
    this.session = session;

    if (session.isFinished()) {
      this.renderCompletionScreen(session.finish(), { celebrate: false }); // cached result, nothing re-recorded
    } else {
      this.renderQuestion();
    }
    return true;
  }

  // ------------------------------------------------------------------------
  // Session lifecycle
  // ------------------------------------------------------------------------

  setPools(words, fallbackWords) {
    this.pool = Array.isArray(words) ? words.slice() : [];
    this.fallbackWords = Array.isArray(fallbackWords) ? fallbackWords.slice() : [];
    this.wordsById = new Map();
    [...this.fallbackWords, ...this.pool].forEach(w => { if (w && w.id != null) this.wordsById.set(w.id, w); });
  }

  /** Words of the original pool that can become questions (blankable example sentence). */
  validPool() {
    return this.pool.filter(canBeTarget);
  }

  /** Questions for `targets` (already chosen / ordered); targets without a blank are skipped. */
  buildQuestions(targets) {
    const hasWord = w => !!(w && w.word);
    const { questions } = buildFillBlankQuestions(targets.filter(canBeTarget), {
      pool: this.pool.filter(hasWord),
      fallback: this.fallbackWords.filter(hasWord),
      optionCount: 4
    });
    return questions.map(q => ({
      targetId: q.targetId,
      item: slimItem(q.item),
      before: q.before,
      after: q.after,
      answer: q.answer,
      options: q.options.map(o => ({ id: o.id, text: o.text })),
      correctOptionId: q.correctOptionId
    }));
  }

  beginSession(targets, meta, config) {
    const questions = this.buildQuestions(targets);
    if (questions.length === 0) {
      this.session = null;
      this.renderEmpty();
      return;
    }
    this.session = createPracticeSession({ kind: KIND, questions, meta, config, recorder: this.recorder });
    this.renderQuestion();
    this.notifyStateChange();
  }

  retryWrong() {
    if (!this.session) return;
    const prev = this.session;
    const targets = prev.wrongAnswers()
      .map(({ question }) => this.wordsById.get(question.targetId) || question.item)
      .filter(canBeTarget);
    if (targets.length === 0) return;
    this.beginSession(targets, prev.retryMeta(), prev.config);
  }

  restart() {
    if (!this.session) return;
    const prev = this.session;
    const next = pickNextBatch(this.validPool(), prev.config.doneIds, prev.config.count ?? 10, shuffle);
    this.beginSession(next.targets, prev.restartMeta(), { ...prev.config, doneIds: next.doneIds });
  }

  notifyStateChange() {
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.getState());
    }
  }

  // ------------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------------

  renderEmpty() {
    this.container.innerHTML = `
      <div class="fill-blank-wrapper" style="text-align: center; padding-top: 40px;">
        <div class="fill-blank-card" style="padding: 40px 28px;">
          <p style="font-size: 15.5px; color: var(--text-muted); margin-bottom: 20px;">
            Không có từ vựng nào có câu ví dụ phù hợp trong phạm vi này.
          </p>
          <button class="btn-3d-primary" id="btnReconfigCompletion">Thiết Lập Bài Mới</button>
        </div>
      </div>
    `;
    this.container.querySelector('#btnReconfigCompletion')?.addEventListener('click', () => {
      if (typeof this.onReconfigure === 'function') this.onReconfigure();
    });
  }

  renderQuestion() {
    const cur = this.session.current();
    const q = cur.question;
    const progressPercent = Math.round(((cur.index + 1) / cur.total) * 100);
    const sentenceHtml = escapeHtml(q.before) + BLANK_HTML + escapeHtml(q.after);

    this.container.innerHTML = `
      <div class="fill-blank-wrapper">

        <!-- Header Progress -->
        <div class="quiz-header fill-blank-header">
          <span class="quiz-progress-text">Câu ${cur.index + 1} / ${cur.total}</span>
          <span class="quiz-score-text">Điểm: ${this.session.score()} đúng</span>
        </div>

        <div class="progress-bar fill-blank-progress">
          <div class="progress-bar-fill" style="width: ${progressPercent}%"></div>
        </div>

        <!-- Question Card -->
        <div class="fill-blank-card">
          <div class="fill-blank-meta-row">
            <span class="fill-blank-type-tag">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
              Điền từ thích hợp vào chỗ trống
            </span>
            <span class="badge-level ${escapeHtml(q.item.level).toLowerCase()}">
              ${escapeHtml(q.item.cambridge_tier)} • ${escapeHtml(q.item.part_of_speech?.vi || '')}
            </span>
          </div>

          <!-- Sentence Box with Blank -->
          <div class="fill-blank-sentence-box">
            <div class="fill-blank-sentence">
              ${sentenceHtml}
            </div>

            <div class="fill-blank-translation" id="fillBlankTranslation">
              <strong>Nghĩa câu:</strong> “${escapeHtml(q.item.example_vi)}”
            </div>
          </div>

          <!-- 4 Multiple Choice Options -->
          <div class="fill-blank-options-grid">
            ${q.options.map((opt, idx) => `
              <button class="fill-blank-option-btn" data-index="${idx}" data-option-id="${escapeHtml(String(opt.id))}">
                <span class="fill-blank-option-letter">${String.fromCharCode(65 + idx)}</span>
                <span>${escapeHtml(opt.text)}</span>
              </button>
            `).join('')}
          </div>

          <!-- Feedback Banner -->
          <div class="fill-blank-feedback" id="fillBlankFeedback"></div>

          <!-- Next Action Row -->
          <div style="text-align: center; margin-top: 10px;">
            <button class="btn-fill-next" id="btnNextQuestion" style="display: none;">
              ${cur.isLast ? 'Xem Kết Quả' : 'Câu Tiếp Theo'}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-left: 6px;"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
          </div>

        </div>

      </div>
    `;

    this.bindQuestionEvents(q);

    if (cur.answer) {
      this.renderFeedbackUI(q, cur.answer);
    }
  }

  bindQuestionEvents(q) {
    this.container.querySelectorAll('.fill-blank-option-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const opt = optionForButton(q, btn);
        if (opt) this.handleAnswer(opt.id);
      });
    });

    this.container.querySelector('#btnNextQuestion')?.addEventListener('click', () => {
      this.handleNext();
    });
  }

  /** Answer the current question with the option whose id is `optionId`. */
  handleAnswer(optionId) {
    if (!this.session || this.session.isFinished()) return;
    const cur = this.session.current();
    if (cur.answer) return;

    const q = cur.question;
    const option = q.options.find(o => o.id === optionId);
    if (!option) return;

    const correct = option.id === q.correctOptionId;
    const payload = { selectedId: option.id, selectedText: option.text };
    const details = correct ? { type: KIND } : { type: KIND, selectedOptionId: option.id, selectedWord: option.text };
    this.session.answer(correct, payload, details);
    sfx.answer(correct, this.session.streak());

    this.renderFeedbackUI(q, this.session.current().answer);
    // hoạt ảnh một lần lúc vừa trả lời (khôi phục bài thì không có các class này)
    this.container.querySelector('#blankSlot')?.classList.add('is-just-filled');
    if (correct) {
      const btn = this.container.querySelector('.fill-blank-option-btn.correct');
      btn?.classList.add('is-just-correct');
      answerBurst(btn, this.session.streak());
      autoAdvanceAfterCorrect(this.container.querySelector('#btnNextQuestion'), 'fill-blank');
    }
    revealInView(this.container.querySelector('#btnNextQuestion'));
    this.notifyStateChange();
  }

  handleNext() {
    if (!this.session || !this.session.current().answer) return;
    const { done } = this.session.next();
    if (!done) {
      withViewTransition(() => {
        scrollRunToTop();
        this.renderQuestion();
        this.notifyStateChange();
      });
      return;
    }

    const result = this.session.finish();
    this.renderCompletionScreen(result);
    this.notifyStateChange();
    if (typeof this.onComplete === 'function') {
      this.onComplete(result);
    }
  }

  renderFeedbackUI(q, answer) {
    const selectedId = answer.payload?.selectedId;
    const isCorrect = !!answer.correct;
    const blankSlot = this.container.querySelector('#blankSlot');
    const feedbackBox = this.container.querySelector('#fillBlankFeedback');
    const translationBox = this.container.querySelector('#fillBlankTranslation');
    const nextBtn = this.container.querySelector('#btnNextQuestion');
    const allBtns = this.container.querySelectorAll('.fill-blank-option-btn');

    // Reveal sentence Vietnamese meaning after answering
    if (translationBox) {
      translationBox.classList.add('is-visible');
    }

    // Disable all options and show colors
    allBtns.forEach(btn => {
      btn.disabled = true;
      const opt = optionForButton(q, btn);
      if (!opt) return;
      if (opt.id === q.correctOptionId) {
        btn.classList.add('correct');
      } else if (opt.id === selectedId && !isCorrect) {
        btn.classList.add('incorrect');
      }
    });

    if (blankSlot) {
      blankSlot.textContent = q.answer;
      blankSlot.className = isCorrect ? 'blank-slot filled-correct' : 'blank-slot filled-incorrect';
    }

    if (feedbackBox) {
      const answerHtml = answerWithBaseHtml(q);
      if (isCorrect) {
        feedbackBox.className = 'fill-blank-feedback is-correct';
        feedbackBox.innerHTML = `
          <span>Chính xác! Bạn đã chọn đúng từ: ${answerHtml}</span>
        `;
      } else {
        feedbackBox.className = 'fill-blank-feedback is-incorrect';
        feedbackBox.innerHTML = `
          <span>Chưa chính xác! Đáp án đúng là: ${answerHtml}</span>
        `;
      }
    }

    if (nextBtn) {
      nextBtn.style.display = 'inline-flex';
    }
  }

  renderCompletionScreen(result, { celebrate = true } = {}) {
    const config = this.session ? this.session.config : {};
    const meta = this.session ? this.session.meta : {};
    const restartCount = resolveCount(config.count ?? 10, this.validPool().length);
    const wrong = Array.isArray(result.wrong) ? result.wrong : [];

    const input = {
      kind: KIND,
      score: result.score,
      total: result.total,
      isCheckpoint: !!result.isCheckpoint,
      isRetry: !!result.isRetry,
      stageId: meta?.stageId ?? null,
      checkpoint: result.checkpoint || null,
      wrongItems: wrong.map(({ question, payload }) => ({
        wordId: question.targetId,
        word: question.item?.word || question.answer || '',
        pos: question.item?.part_of_speech?.vi ?? '',
        meaning: question.item?.meaning_vi || '',
        picked: payload?.selectedText || '',
        speakText: question.item?.word || ''
      })),
      restartCount,
      remainingCount: Array.isArray(config.doneIds) ? remainingInPool(this.validPool(), config.doneIds) : undefined
    };

    const handlers = {
      retryWrong: () => this.retryWrong(),
      reconfigure: () => { if (typeof this.onReconfigure === 'function') this.onReconfigure(); }
    };
    // A restore without the original pools leaves nothing to restart from.
    if (restartCount > 0) handlers.restart = () => this.restart();

    renderResultScreen(this.container, input, handlers, { celebrate });
  }
}
