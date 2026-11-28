// ==========================================================================
// MYENGLISHLIB - QUIZ CHALLENGE ENGINE
// 4-choice questions (En->Vi, Vi->En, Mixed) chạy trên Practice Session.
// Session lo chấm điểm / ghi nhận / kết thúc / checkpoint; engine chỉ lo UI.
// ==========================================================================

import { audioPlayer } from '../shared/audio.js';
import { escapeHtml } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { CHECKPOINT_PASS_PERCENT, TOTAL_STAGES } from '../core/progress/policy.js';
import { createPracticeSession, restorePracticeSession } from '../core/session/practice-session.js';
import { buildChoiceQuestions } from '../core/session/choice-questions.js';
import { storageRecorder } from '../core/session/storage-recorder.js';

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
    const targets = shuffle(this.pool).slice(0, resolveCount(count, this.pool.length));
    this.launch(targets, { ...(meta || {}), mode }, config);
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
      this.renderResult(session.finish()); // kết quả cache — không ghi nhận lại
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
    const config = this.session.config;
    const targets = shuffle(this.pool).slice(0, resolveCount(config.count, this.pool.length));
    this.launch(targets, this.session.restartMeta(), config);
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

    audioPlayer.speak(isCorrect ? 'Excellent!' : 'Nice try!');
    this.applyAnsweredState(q, optionId, false);
    this.notifyStateChange();
  }

  nextQuestion() {
    if (!this.session || this.session.isFinished()) return;
    if (!this.session.current().answer) return;

    const { done } = this.session.next();
    if (!done) {
      this.renderQuestion(false);
      this.notifyStateChange();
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

    if (feedbackBox) {
      if (isCorrect) {
        feedbackBox.innerHTML = isRestoring ? `
          <span style="color: var(--accent-green); font-weight: 700; font-family: var(--font-family-base);">
            Chính xác! Đáp án hoàn toàn đúng
          </span>
        ` : `
          <span style="color: #27ae60; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#27ae60" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
            Chính xác! Đáp án hoàn toàn đúng
          </span>
        `;
      } else {
        feedbackBox.innerHTML = `
          <span style="color: var(--secondary-blue); font-weight: 600; font-family: var(--font-family-base);">Chưa chính xác. Đáp án đúng là: <strong>${correctAnswerText(q)}</strong></span>
        `;
      }
    }

    const nextBtn = this.container.querySelector('#btnQuizNext');
    if (nextBtn) nextBtn.style.display = 'inline-flex';
  }

  renderQuestion(isRestoring = false) {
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
          <span class="quiz-score-badge">Điểm: ${this.session.score()} đúng</span>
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
            ${cur.isLast ? 'Xem kết quả' : 'Câu tiếp theo'}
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
        audioPlayer.speak(q.target.word);
      }
    }

    // Khôi phục trạng thái đã trả lời (reload giữa lúc đang xem feedback)
    if (cur.answer) {
      this.applyAnsweredState(q, answeredId, true);
    }
  }

  renderResult(result) {
    const { score, total, percent, isCheckpoint, isRetry, checkpoint } = result;
    const stageId = Number(this.session.meta.stageId) || null;
    const isRealCheckpoint = isCheckpoint && !isRetry;

    const wrongItems = result.wrong
      .map(w => {
        const target = this.wordsById.get(w.question.targetId);
        return target ? { target, correctAnswer: correctAnswerText({ target, type: w.question.type }) } : null;
      })
      .filter(Boolean);

    let titleText = '';
    let subtitleText = '';

    if (isRealCheckpoint) {
      if (checkpoint?.passed) {
        titleText = `Xuất Sắc! Vượt Qua Checkpoint Chặng ${stageId}!`;
        subtitleText = `Bạn đạt <strong>${score}/${total}</strong> câu (${percent}% &ge; ${CHECKPOINT_PASS_PERCENT}%). Chặng ${stageId < TOTAL_STAGES ? stageId + 1 : TOTAL_STAGES} đã chính thức được mở khóa!`;
      } else {
        titleText = `Chưa Đạt Checkpoint Chặng ${stageId}`;
        subtitleText = `Bạn đạt <strong>${score}/${total}</strong> câu (${percent}%). Cần đạt từ ${CHECKPOINT_PASS_PERCENT}% để mở khóa chặng tiếp theo. Hãy ôn lại từ sai bên dưới nhé!`;
      }
    } else if (isCheckpoint) {
      titleText = `Hoàn Thành Ôn Lại Từ Sai (Checkpoint Chặng ${stageId})`;
      subtitleText = `Bạn đã trả lời đúng <strong>${score}/${total}</strong> câu hỏi (${percent}%). Lượt ôn lại không tính vào Checkpoint — hãy làm lại Checkpoint để mở khóa chặng tiếp theo.`;
    } else {
      titleText = percent >= CHECKPOINT_PASS_PERCENT ? 'Xuất Sắc! Bạn Đã Vượt Qua!' : 'Luyện Tập Hoàn Thành!';
      subtitleText = `Bạn đã trả lời đúng <strong>${score}/${total}</strong> câu hỏi (${percent}%)`;
    }

    const mistakesHtml = wrongItems.length > 0 ? `
      <div class="mistakes-review-card">
        <div class="mistakes-review-header">
          <h4 class="mistakes-review-title">
            Từ Cần Lưu Ý (${wrongItems.length} từ)
          </h4>
          <span class="mistakes-review-badge">Đã lưu vào Sổ từ sai</span>
        </div>
        <div class="mistakes-review-list">
          ${wrongItems.map(item => `
            <div class="mistake-review-item">
              <div>
                <strong class="mistake-word-title">${escapeHtml(item.target.word)}</strong>
                <span class="mistake-word-pos">(${escapeHtml(item.target.part_of_speech?.vi || '')})</span>
                <div class="mistake-word-meaning">${escapeHtml(item.target.meaning_vi)}</div>
              </div>
              <div class="mistake-correct-answer">
                <span>Đáp án:</span> <strong>${item.correctAnswer}</strong>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : '';

    this.container.innerHTML = `
      <div class="quiz-container" style="text-align: center;">
        <div style="margin-bottom: 16px; color: ${isRealCheckpoint && !checkpoint?.passed ? 'var(--secondary-blue)' : 'var(--primary-blue)'}; display: flex; justify-content: center;">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.82 2.67 3.32 3.19L10 19H8v2h8v-2h-2.71l-.71-2.87c1.5-.52 2.69-1.69 3.32-3.19C18.08 12.63 20 10.55 20 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>
        </div>
        <h2 style="font-size: 26px; color: var(--primary-blue); margin-bottom: 8px;">
          ${titleText}
        </h2>
        <p style="font-size: 15.5px; color: var(--text-muted); margin-bottom: 20px;">
          ${subtitleText}
        </p>

        <div style="display: flex; justify-content: center; gap: 16px; margin-bottom: 20px; flex-wrap: wrap;">
          <div class="stat-chip streak" style="font-size: 15px; padding: 10px 22px;">
            Điểm số: ${score}/${total} câu (${percent}%)
          </div>
        </div>

        ${mistakesHtml}

        <div style="display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; margin-top: 24px;">
          ${wrongItems.length > 0 ? `
            <button class="btn-3d-primary" id="btnRetryWrongQuiz">
              Ôn lại ${wrongItems.length} từ vừa sai
            </button>
          ` : ''}

          <button class="${wrongItems.length > 0 ? 'btn-3d-secondary' : 'btn-3d-primary'}" id="btnRestartQuiz">
            ${isCheckpoint ? 'Làm lại Checkpoint' : 'Làm lại bài'}
          </button>

          ${isRealCheckpoint && checkpoint?.nextStageUnlocked ? `
            <a href="flashcard.html?stage=${stageId + 1}" class="btn-3d-secondary">
              Học Thẻ Chặng ${stageId + 1}
            </a>
          ` : ''}

          <a href="index.html" class="btn-3d-secondary">
            Về Bản Đồ Lộ Trình
          </a>

          ${!isCheckpoint ? `
            <button class="btn-3d-secondary" id="btnReconfigQuizCompletion">
              Thiết lập bài mới
            </button>
          ` : ''}
        </div>
      </div>
    `;

    this.container.querySelector('#btnRetryWrongQuiz')?.addEventListener('click', () => {
      this.retryWrong();
    });

    this.container.querySelector('#btnRestartQuiz')?.addEventListener('click', () => {
      this.restart();
    });

    this.container.querySelector('#btnReconfigQuizCompletion')?.addEventListener('click', () => {
      if (typeof this.onReconfigure === 'function') {
        this.onReconfigure();
      }
    });
  }
}
