// ==========================================================================
// MYENGLISHLIB - QUIZ CHALLENGE ENGINE
// 4-choice questions (En->Vi, Vi->En, Mixed) chạy trên Practice Session.
// Session lo chấm điểm / ghi nhận / kết thúc / checkpoint; engine chỉ lo UI.
// ==========================================================================

import { audioPlayer } from '../shared/audio.js';
import { sfx } from '../shared/sfx.js';
import { escapeHtml } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { firstBatch, pickNextBatch, remainingInPool } from '../core/practice/next-batch.js';
import { createPracticeSession, restorePracticeSession } from '../core/session/practice-session.js';
import { buildChoiceQuestions } from '../core/session/choice-questions.js';
import { storageRecorder } from '../core/session/storage-recorder.js';
import { renderResultScreen } from '../components/result-screen.js';
import { answerBurst } from '../components/particles.js';
import { withViewTransition, revealInView, scrollRunToTop } from '../components/motion.js';
import { autoAdvanceAfterCorrect } from '../components/auto-advance.js';

const KIND = 'quiz';
const STATE_VERSION = 2;

/** 'all' → toàn bộ pool, còn lại → min(parseInt(count) || 10, available). */
function resolveCount(count, available) {
  if (count === 'all') return available;
  return Math.min(parseInt(count, 10) || 10, available);
}

/** Câu hỏi lưu trong session chỉ giữ id (state nhỏ, JSON-safe). */
function toSessionQuestion(q) {
  return {
    targetId: q.targetId,
    optionIds: q.options.map(o => o.id),
    correctOptionId: q.correctOptionId,
    type: q.type
  };
}

/** Dựng lại câu hỏi đầy đủ (word objects) từ câu hỏi dạng id. null nếu thiếu từ. */
function hydrateQuestion(sq, wordsById) {
  const target = wordsById.get(sq.targetId);
  if (!target || !Array.isArray(sq.optionIds)) return null;
  const options = sq.optionIds.map(id => wordsById.get(id));
  if (options.some(o => !o)) return null;
  return { targetId: sq.targetId, target, options, correctOptionId: sq.correctOptionId, type: sq.type };
}

function uniqueById(words) {
  const seen = new Set();
  return words.filter(w => {
    if (!w || seen.has(w.id)) return false;
    seen.add(w.id);
    return true;
  });
}

function correctAnswerText(q) {
  return q.type === 'en_to_vi' ? escapeHtml(q.target.meaning_vi) : escapeHtml(q.target.word);
}

export class QuizController {
  constructor(container, { onComplete, onReconfigure, onStateChange, recorder = storageRecorder } = {}) {
    this.container = container;
    this.onComplete = onComplete || null;
    this.onReconfigure = onReconfigure || null;
    this.onStateChange = onStateChange || null;
    this.recorder = recorder;

    this.session = null;
    this.questions = [];        // câu hỏi đầy đủ (word objects), song song với session
    this.pool = [];             // pool GỐC — dùng cho ôn lại / làm lại
    this.fallback = [];
    this.wordsById = new Map();
    this.resultScreen = null;   // { destroy() } của màn hình kết quả đang hiển thị
  }

  // ------------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------------

  start({ words = [], count = 10, mode = 'mixed', fallbackWords = [], meta = {} } = {}) {
    this.pool = uniqueById(words || []);
    this.fallback = uniqueById(fallbackWords || []);
    this.wordsById = new Map([...this.fallback, ...this.pool].map(w => [w.id, w]));

    const config = {
      mode,
      count,
      poolIds: this.pool.map(w => w.id),
      fallbackIds: this.fallback.map(w => w.id)
    };
    const first = firstBatch(this.pool, count, shuffle);
    config.doneIds = first.doneIds;
    this.launch(first.targets, { ...(meta || {}), mode }, config);
  }

  getState() {
    if (!this.session) return null;
    return { v: STATE_VERSION, kind: KIND, session: this.session.getState(), view: {} };
  }

  restore(state, { wordsById } = {}) {
    if (!state || state.v !== STATE_VERSION || state.kind !== KIND || !state.session) return false;
    if (!(wordsById instanceof Map)) return false;

    const session = restorePracticeSession(state.session, { recorder: this.recorder });
    if (!session || session.kind !== KIND) return false;

    const questions = [];
    for (const sq of session.getState().questions) {
      const q = hydrateQuestion(sq, wordsById);
      if (!q) return false;
      questions.push(q);
    }

    const config = session.config;
    const lookup = ids => (Array.isArray(ids) ? ids : []).map(id => wordsById.get(id)).filter(Boolean);
    this.pool = lookup(config.poolIds);
    this.fallback = lookup(config.fallbackIds);
    this.wordsById = wordsById;
    this.questions = questions;
    this.session = session;

    if (session.isFinished()) {
      this.renderResult(session.finish(), { celebrate: false }); // kết quả cache — không ghi nhận lại, không ăn mừng lại
    } else {
      this.renderQuestion(true);
    }
    return true;
  }

  // ------------------------------------------------------------------------
  // Session flow
  // ------------------------------------------------------------------------

  launch(targets, meta, config) {
    this.questions = buildChoiceQuestions(targets, { pool: this.pool, fallback: this.fallback, mode: config.mode });
    this.session = createPracticeSession({
      kind: KIND,
      questions: this.questions.map(toSessionQuestion),
      meta,
      config,
      recorder: this.recorder
    });
    this.renderQuestion(false);
    this.notifyStateChange();
  }

  /** "Ôn lại từ sai": chỉ các từ sai, distractor vẫn lấy từ pool gốc, không tính checkpoint. */
  retryWrong() {
    if (!this.session) return;
    const targets = uniqueById(this.session.wrongAnswers().map(w => this.wordsById.get(w.question.targetId)));
    if (targets.length === 0) return;
    this.launch(shuffle(targets), this.session.retryMeta(), this.session.config);
  }

  /** "Làm lại": pool gốc, số câu gốc. */
  restart() {
    if (!this.session) return;
    const prev = this.session.config;
    const next = pickNextBatch(this.pool, prev.doneIds, prev.count, shuffle);
    this.launch(next.targets, this.session.restartMeta(), { ...prev, doneIds: next.doneIds });
  }

  notifyStateChange() {
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.getState());
    }
  }

  handleAnswer(optionId) {
    if (!this.session || this.session.isFinished()) return;
    const cur = this.session.current();
    if (cur.answer) return;
    const q = this.questions[cur.index];
    if (!q) return;

    const isCorrect = optionId === q.correctOptionId;
    const details = { type: 'quiz', mode: q.type };
    if (!isCorrect) details.selectedOptionId = optionId;
    this.session.answer(isCorrect, { selectedId: optionId }, details);

    sfx.answer(isCorrect, this.session.streak());
    audioPlayer.speakAuto(isCorrect ? 'Excellent!' : 'Nice try!');
    this.applyAnsweredState(q, optionId, false);
    if (isCorrect) {
      const btn = this.container.querySelector(`.quiz-option-btn[data-id="${optionId}"]`);
      btn?.classList.add('is-just-correct');   // nén/giãn một lần, không chạy lại khi khôi phục
      answerBurst(btn, this.session.streak());
      autoAdvanceAfterCorrect(this.container.querySelector('#btnQuizNext'), 'quiz');
    }
    revealInView(this.container.querySelector('#btnQuizNext'));
    this.notifyStateChange();
  }

  nextQuestion() {
    if (!this.session || this.session.isFinished()) return;
    if (!this.session.current().answer) return;

    const { done } = this.session.next();
    if (!done) {
      withViewTransition(() => {
        scrollRunToTop();
        this.renderQuestion(false);
        this.notifyStateChange();
      });
      return;
    }

    const result = this.session.finish();
    this.renderResult(result);
    this.notifyStateChange();
    if (typeof this.onComplete === 'function') {
      this.onComplete(result);
    }
  }

  // ------------------------------------------------------------------------
  // Rendering (chỉ trong this.container)
  // ------------------------------------------------------------------------

  applyAnsweredState(q, selectedId, isRestoring) {
    const isCorrect = selectedId === q.correctOptionId;
    const feedbackBox = this.container.querySelector('#quizFeedback');

    this.container.querySelectorAll('.quiz-option-btn').forEach(btn => {
      const btnId = parseInt(btn.dataset.id, 10);
      if (btnId === q.correctOptionId) {
        btn.classList.add('correct');
      } else if (btnId === selectedId && !isCorrect) {
        btn.classList.add('incorrect');
      }
      btn.disabled = true;
    });

    // Một cách vẽ cho cả lúc vừa trả lời và lúc khôi phục sau F5 (màu qua token, CSS ở components.css)
    if (feedbackBox) {
      feedbackBox.innerHTML = isCorrect
        ? `<span class="quiz-feedback-msg is-correct"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>Chính xác! Đáp án hoàn toàn đúng</span>`
        : `<span class="quiz-feedback-msg is-wrong">Chưa chính xác. Đáp án đúng là: <strong>${correctAnswerText(q)}</strong></span>`;
    }

    const nextBtn = this.container.querySelector('#btnQuizNext');
    if (nextBtn) nextBtn.style.display = 'inline-flex';
  }

  renderQuestion(isRestoring = false) {
    this.resultScreen?.destroy?.();
    this.resultScreen = null;
    const cur = this.session ? this.session.current() : null;
    const q = cur ? this.questions[cur.index] : null;
    if (!q) {
      this.container.innerHTML = '';
      return;
    }

    const isEnToVi = q.type === 'en_to_vi';
    const answeredId = cur.answer ? cur.answer.payload?.selectedId ?? null : null;

    this.container.innerHTML = `
      <div class="quiz-container">
        <!-- Header -->
        <div class="quiz-header">
          <span class="quiz-progress-text">Câu hỏi ${cur.index + 1} / ${cur.total}</span>
          <span class="quiz-score-text">Điểm: ${this.session.score()} đúng</span>
        </div>

        <!-- Question Prompt -->
        <div class="quiz-question-box">
          <div class="quiz-prompt-label">
            ${isEnToVi ? 'Nghĩa tiếng Việt của từ sau là gì?' : 'Từ tiếng Anh nào có nghĩa là:'}
          </div>
          <div class="quiz-target-word">
            ${isEnToVi ? escapeHtml(q.target.word) : `"${escapeHtml(q.target.meaning_vi)}"`}
            ${isEnToVi ? `
              <button class="icon-btn" id="btnQuizAudio" style="display: inline-flex; vertical-align: middle; margin-left: 8px;" title="Nghe phát âm">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
              </button>
            ` : ''}
          </div>
          <div style="font-size: 14px; color: var(--text-muted);">
            ${escapeHtml(q.target.part_of_speech?.vi || '')} • Chủ đề: ${escapeHtml(q.target.topic || '')}
          </div>
        </div>

        <!-- 4 Options Grid -->
        <div class="quiz-options-grid">
          ${q.options.map((opt, idx) => `
            <button class="quiz-option-btn" data-id="${opt.id}">
              ${String.fromCharCode(65 + idx)}. ${isEnToVi ? escapeHtml(opt.meaning_vi) : `${escapeHtml(opt.word)} <span style="font-size: 12px; color: var(--text-muted);">(${escapeHtml(opt.part_of_speech?.vi || '')})</span>`}
            </button>
          `).join('')}
        </div>

        <!-- Feedback & Next Button -->
        <div class="quiz-feedback-box" id="quizFeedback"></div>

        <div style="text-align: center;">
          <button class="btn-3d-primary" id="btnQuizNext" style="display: none; padding: 12px 48px;">
            ${cur.isLast ? 'Xem Kết Quả' : 'Câu Tiếp Theo'}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-left: 6px; vertical-align: -2px;"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
        </div>
      </div>
    `;

    this.container.querySelectorAll('.quiz-option-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.handleAnswer(parseInt(btn.dataset.id, 10));
      });
    });

    this.container.querySelector('#btnQuizNext')?.addEventListener('click', () => {
      this.nextQuestion();
    });

    if (isEnToVi) {
      this.container.querySelector('#btnQuizAudio')?.addEventListener('click', () => {
        audioPlayer.speak(q.target.word);
      });
      if (!isRestoring && !cur.answer) {
        audioPlayer.speakAuto(q.target.word);
      }
    }

    // Khôi phục trạng thái đã trả lời (reload giữa lúc đang xem feedback)
    if (cur.answer) {
      this.applyAnsweredState(q, answeredId, true);
    }
  }

  /** Map kết quả session → input của màn hình kết quả dùng chung (js/components/result-screen.js). */
  buildResultInput(result) {
    const { score, total, isCheckpoint, isRetry, checkpoint } = result;

    const wrongItems = result.wrong
      .map(w => {
        const target = this.wordsById.get(w.question.targetId);
        if (!target) return null;
        const chosen = this.wordsById.get(w.payload?.selectedId);
        const picked = chosen ? (w.question.type === 'en_to_vi' ? chosen.meaning_vi : chosen.word) : '';
        return {
          wordId: target.id,
          word: target.word,
          pos: target.part_of_speech?.vi ?? '',
          meaning: target.meaning_vi,
          picked: picked || '',
          speakText: target.word
        };
      })
      .filter(Boolean);

    return {
      kind: KIND,
      score,
      total,
      isCheckpoint: !!isCheckpoint,
      isRetry: !!isRetry,
      stageId: Number(this.session.meta.stageId) || null,
      checkpoint: isCheckpoint && !isRetry ? (checkpoint ?? null) : null,
      wrongItems,
      restartCount: resolveCount(this.session.config.count, this.pool.length),
      remainingCount: Array.isArray(this.session.config.doneIds) ? remainingInPool(this.pool, this.session.config.doneIds) : undefined
    };
  }

  renderResult(result, { celebrate = true } = {}) {
    this.resultScreen?.destroy?.();
    const handlers = {
      retryWrong: () => this.retryWrong(),
      restart: () => this.restart()
    };
    if (typeof this.onReconfigure === 'function') {
      handlers.reconfigure = () => this.onReconfigure();
    }
    this.resultScreen = renderResultScreen(this.container, this.buildResultInput(result), handlers, { celebrate });
  }
}
