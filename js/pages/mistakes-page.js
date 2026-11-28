// ==========================================================================
// MYENGLISHLIB - MISTAKE BANK (SỔ TỪ SAI) PAGE CONTROLLER & PRACTICE RUNNER
// - Danh sách từ sai tối giản: số từ sai & nút Luyện Lại
// - Mục ôn luyện riêng biệt: HOÀN TOÀN KHÔNG ĐỘNG CHẠM TIẾN ĐỘ test.html
// - Quy tắc sửa lỗi: Chỉ coi là khắc phục xong khi kiểm tra lại và đúng 3 lần liên tiếp
// ==========================================================================

import { storage, updateHeaderStats, STORAGE_KEYS } from '../core/storage.js';
import { getVocabularyWords } from '../utils/data-loader.js';
import { audioPlayer } from '../shared/audio.js';
import { escapeHtml } from '../utils/sanitize.js';
import { shuffle } from '../utils/shuffle.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { RESOLVE_STREAK, DAY_MS } from '../core/progress/policy.js';
import { createPracticeSession, restorePracticeSession } from '../core/session/practice-session.js';
import { buildChoiceQuestions } from '../core/session/choice-questions.js';
import { storageRecorder } from '../core/session/storage-recorder.js';

const STORAGE_KEY_MISTAKE_PRACTICE = 'myenglishlib_active_mistake_practice';
const RUNNER_STATE_VERSION = 2;

/**
 * Lượt ôn đang dở, lưu trong localStorage (hết hạn sau 24 giờ).
 * State cũ / hỏng / hết hạn → bị xoá, load() trả về null.
 */
const savedPractice = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_MISTAKE_PRACTICE);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      const fresh = saved && saved.v === RUNNER_STATE_VERSION
        && typeof saved.timestamp === 'number' && Date.now() - saved.timestamp <= DAY_MS;
      if (fresh) return saved;
    } catch (e) {
      console.warn('Error reading mistake practice session:', e);
    }
    this.clear();
    return null;
  },
  save(state) {
    try {
      localStorage.setItem(STORAGE_KEY_MISTAKE_PRACTICE, JSON.stringify({ ...state, timestamp: Date.now() }));
    } catch (e) {
      console.warn('Unable to save mistake practice state:', e);
    }
  },
  clear() {
    try {
      localStorage.removeItem(STORAGE_KEY_MISTAKE_PRACTICE);
    } catch (e) {}
  }
};

/**
 * Ôn từ sai chỉ ghi Word Progress (chấm tiến độ khắc phục); không tính là một bài
 * kiểm tra, không ghi lịch sử làm bài / checkpoint của test.html.
 */
const mistakesRecorder = {
  recordAnswer: (wordId, correct, details) => storageRecorder.recordAnswer(wordId, correct, details),
  finishCheckpoint: () => null,
  recordAttempt: () => {},
  incrementCompletedTests: () => {}
};

const isRenderableQuestion = (q) =>
  !!q && !!q.target && Array.isArray(q.options) && q.options.length >= 2
  && q.options.some(o => o && o.id === q.correctOptionId);

/**
 * MistakePracticeRunner: vẽ một Practice Session kind 'mistakes' vào container.
 * Chấm điểm, ghi nhận và kết thúc đều đi qua session; runner chỉ lo giao diện.
 */
class MistakePracticeRunner {
  /**
   * @param {HTMLElement} container
   * @param {Array<object>} allWords
   * @param {{ onStateChange?: Function, onComplete?: Function, onEmpty?: Function, onBackToList?: Function, recorder?: object }} [callbacks]
   */
  constructor(container, allWords, { onStateChange, onComplete, onEmpty, onBackToList, recorder = mistakesRecorder } = {}) {
    this.container = container;
    this.allWords = allWords;
    this.wordsById = new Map(allWords.map(w => [w.id, w]));
    this.onStateChange = onStateChange;
    this.onComplete = onComplete;
    this.onEmpty = onEmpty;
    this.onBackToList = onBackToList;
    this.recorder = recorder;

    this.session = null;
    this.resolvedIds = new Set();
  }

  /** targetMistakes: bản ghi Word Progress { id, wrongCount, ... }. Từ không có trong từ điển bị bỏ qua. */
  start(targetMistakes, count = 10) {
    const known = (targetMistakes || []).filter(m => m && this.wordsById.has(m.id));

    // Ưu tiên các từ sai nhiều nhất, cắt theo số lượng chọn, rồi xáo trộn thứ tự
    const prioritized = [...known].sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0));
    const targets = shuffle(prioritized.slice(0, count)).map(m => this.wordsById.get(m.id));
    const questions = buildChoiceQuestions(targets, { pool: this.allWords, mode: 'mixed' })
      .filter(isRenderableQuestion);

    if (questions.length === 0) {
      if (this.onEmpty) this.onEmpty();
      return false;
    }

    this.resolvedIds = new Set();
    this.session = createPracticeSession({
      kind: 'mistakes',
      questions,
      meta: {},
      config: { count, targetIds: questions.map(q => q.targetId) },
      recorder: this.recorder
    });

    this.emitState();
    this.renderQuestion();
    return true;
  }

  getState() {
    return {
      v: RUNNER_STATE_VERSION,
      kind: 'mistakes',
      session: this.session ? this.session.getState() : null,
      view: { resolvedIds: Array.from(this.resolvedIds) }
    };
  }

  /** Khôi phục từ getState(). false nếu state không hợp lệ — caller xoá state và hiện danh sách. */
  restore(state) {
    if (!state || state.v !== RUNNER_STATE_VERSION || state.kind !== 'mistakes') return false;

    const session = restorePracticeSession(state.session, { recorder: this.recorder });
    if (!session || session.kind !== 'mistakes') return false;
    const { questions } = session.getState();
    if (questions.length === 0 || !questions.every(isRenderableQuestion)) return false;

    this.session = session;
    const resolved = Array.isArray(state.view?.resolvedIds) ? state.view.resolvedIds : [];
    this.resolvedIds = new Set(resolved.filter(id => typeof id === 'number'));

    if (session.isFinished()) {
      this.showSummary(session.finish());
    } else {
      this.renderQuestion();
    }
    return true;
  }

  emitState() {
    if (this.onStateChange) this.onStateChange(this.getState());
  }

  consecutiveCorrect(wordId) {
    return storage.getWordProgress(wordId)?.consecutiveCorrect || 0;
  }

  renderQuestion() {
    const { index, total, question: q, answer, isLast } = this.session.current();
    if (!q) return;

    const isEnToVi = q.type === 'en_to_vi';
    const consecutive = this.consecutiveCorrect(q.targetId);

    // Mini dots chỉ báo tiến độ RESOLVE_STREAK lần đúng
    const dotsHtml = Array.from({ length: RESOLVE_STREAK }, (_, i) =>
      `<span class="dot-indicator ${consecutive >= i + 1 ? 'dot-active' : ''}" title="Lần ${i + 1}"></span>`
    ).join('\n              ');

    this.container.innerHTML = `
      <div class="quiz-container" style="padding: 28px 32px 24px;">
        <!-- Header phiên ôn -->
        <div class="quiz-header" style="margin-bottom: 18px; justify-content: center;">
          <span class="quiz-progress-text" style="font-weight: 700; color: var(--text-dark);">
            Câu hỏi ${index + 1} / ${total}
          </span>
        </div>

        <!-- Question Prompt Box -->
        <div class="quiz-question-box" style="margin-bottom: 20px;">
          <div style="display: flex; align-items: center; justify-content: center; gap: 12px; margin-bottom: 8px;">
            <div class="quiz-target-word" style="margin-bottom: 0; font-size: 32px;">
              ${isEnToVi ? escapeHtml(q.target.word) : escapeHtml(q.target.meaning_vi)}
            </div>
            ${isEnToVi ? `
              <button class="icon-btn btn-speak" id="btnPracticeSpeak" title="Nghe phát âm">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                </svg>
              </button>
            ` : ''}
          </div>

          <!-- Trạng thái tiến độ sửa từ này -->
          <div style="display: inline-flex; align-items: center; gap: 8px; margin-top: 8px; padding: 5px 14px; background: var(--theme-subtle-bg); border-radius: 20px; font-size: 13px; color: var(--text-muted); font-weight: 600;">
            <span>Tiến độ khắc phục:</span>
            <div class="practice-consecutive-dots" style="display: inline-flex; gap: 6px;">
              ${dotsHtml}
            </div>
            <strong id="practiceConsecutiveText" style="color: var(--text-dark);">${consecutive}/${RESOLVE_STREAK} lần đúng</strong>
          </div>
        </div>

        <!-- 4 Options Grid -->
        <div class="quiz-options-grid" style="margin-bottom: 14px;">
          ${q.options.map((opt, i) => {
            const letter = ['A', 'B', 'C', 'D'][i];
            const text = isEnToVi ? opt.meaning_vi : opt.word;
            return `
              <button class="quiz-option-btn" data-id="${opt.id}" style="font-size: 16px;">
                <span class="quiz-option-letter">${letter}.</span> ${escapeHtml(text)}
              </button>
            `;
          }).join('')}
        </div>

        <!-- Feedback & Next Action Box -->
        <div class="quiz-feedback-box" id="practiceFeedbackBox" style="min-height: 28px; margin-bottom: 10px;"></div>

        <div style="text-align: center;">
          <button class="btn-3d-primary" id="btnNextQuestion" style="display: none; padding: 11px 30px; font-size: 15px;">
            ${isLast ? 'Xem Kết Quả' : 'Câu Tiếp Theo'}
          </button>
        </div>
      </div>
    `;

    // Gắn sự kiện phát âm
    const btnSpeak = this.container.querySelector('#btnPracticeSpeak');
    if (btnSpeak) {
      btnSpeak.addEventListener('click', () => {
        audioPlayer.speak(q.target.word);
      });
      if (!answer) {
        try {
          audioPlayer.speak(q.target.word);
        } catch (e) {}
      }
    }

    this.container.querySelector('#btnNextQuestion')?.addEventListener('click', () => this.handleNext());

    // Đã trả lời trước đó (khôi phục tiến độ khi sang trang khác quay lại)
    if (answer) {
      this.applyAnsweredState(q, answer.payload?.selectedId ?? null);
    } else {
      this.container.querySelectorAll('.quiz-option-btn').forEach(btn => {
        btn.addEventListener('click', () => this.handleAnswer(parseInt(btn.dataset.id, 10)));
      });
    }
  }

  handleAnswer(selectedId) {
    const { question: q, answer } = this.session.current();
    if (!q || answer) return;

    const isCorrect = selectedId === q.correctOptionId;
    const details = isCorrect
      ? { type: 'mistake_practice', mode: q.type }
      : { type: 'mistake_practice', mode: q.type, selectedOptionId: selectedId };
    const { recorded } = this.session.answer(isCorrect, { selectedId }, details);
    if (!recorded) return;

    if (isCorrect && this.consecutiveCorrect(q.targetId) >= RESOLVE_STREAK) {
      this.resolvedIds.add(q.targetId);
    }

    this.applyAnsweredState(q, selectedId);
    this.emitState();
  }

  handleNext() {
    const { done } = this.session.next();
    if (!done) {
      this.emitState();
      this.renderQuestion();
      return;
    }
    this.showSummary(this.session.finish());
  }

  applyAnsweredState(q, selectedId) {
    const isCorrect = selectedId === q.correctOptionId;
    const feedbackBox = this.container.querySelector('#practiceFeedbackBox');
    const btnNext = this.container.querySelector('#btnNextQuestion');

    this.container.querySelectorAll('.quiz-option-btn').forEach(btn => {
      const bId = parseInt(btn.dataset.id, 10);
      if (bId === q.correctOptionId) {
        btn.classList.add('correct');
      } else if (bId === selectedId && !isCorrect) {
        btn.classList.add('incorrect');
      }
      btn.disabled = true;
    });

    const newConsecutive = this.consecutiveCorrect(q.targetId);
    this.container.querySelectorAll('.practice-consecutive-dots .dot-indicator').forEach((dot, idx) => {
      dot.classList.toggle('dot-active', idx < newConsecutive);
    });
    const consecutiveText = this.container.querySelector('#practiceConsecutiveText');
    if (consecutiveText) {
      consecutiveText.textContent = `${newConsecutive}/${RESOLVE_STREAK} lần đúng`;
    }

    if (feedbackBox) {
      if (isCorrect) {
        const label = newConsecutive >= RESOLVE_STREAK ? 'Từ này đã được khắc phục' : 'Chính xác';
        feedbackBox.innerHTML = `
            <div style="color: #27ae60; font-weight: 700; font-size: 15px; display: inline-flex; align-items: center; gap: 6px;">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#27ae60" stroke-width="3">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
              <span>${label}</span>
            </div>
          `;
      } else {
        const correctStr = q.type === 'en_to_vi' ? escapeHtml(q.target.meaning_vi) : escapeHtml(q.target.word);
        feedbackBox.innerHTML = `
          <div style="color: #c0392b; font-weight: 600; font-size: 14.5px; display: inline-flex; align-items: center; gap: 6px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#c0392b" stroke-width="3">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
            <span>Đáp án đúng: <strong>${correctStr}</strong></span>
          </div>
        `;
      }
    }

    if (btnNext) {
      btnNext.style.display = 'inline-flex';
    }
  }

  activeMistakes() {
    return storage.getAllMistakes().filter(m => !m.isResolved && this.wordsById.has(m.id));
  }

  showSummary(result) {
    if (this.onComplete) this.onComplete(result);

    const { score, total, percent } = result;
    const resolvedCount = this.resolvedIds.size;
    // Số từ còn sai trong toàn bộ kho (chỉ tính từ có trong từ điển)
    const remainingCount = this.activeMistakes().length;

    this.container.innerHTML = `
      <div class="quiz-container" style="text-align: center; padding: 36px 32px;">
        <div style="margin-bottom: 16px; color: #27ae60; display: flex; justify-content: center;">
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="16 10 11 15 8 12"></polyline>
          </svg>
        </div>

        <h2 style="font-size: 26px; color: var(--text-dark); margin-bottom: 8px;">
          Hoàn Thành Lượt Ôn Luyện!
        </h2>
        <p style="font-size: 15.5px; color: var(--text-muted); margin-bottom: 24px;">
          Bạn đã trả lời đúng <strong>${score}/${total}</strong> câu hỏi (${percent}%).
        </p>

        <!-- Thẻ thống kê kết quả -->
        <div style="display: flex; justify-content: center; gap: 14px; margin-bottom: 30px; flex-wrap: wrap;">
          <div style="font-size: 14.5px; font-weight: 700; padding: 8px 20px; background: #e6f4ea; color: #137333; border-radius: 999px; display: inline-flex; align-items: center; gap: 6px;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#137333" stroke-width="3" style="vertical-align: -1px;">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>Khắc phục thành công (${RESOLVE_STREAK}/${RESOLVE_STREAK}): ${resolvedCount} từ</span>
          </div>

          <div style="font-size: 14.5px; font-weight: 700; padding: 8px 20px; background: #fcd5d8; color: #9c1f2e; border-radius: 999px; display: inline-flex; align-items: center; gap: 8px;">
            <span>Số từ cần luyện</span>
            <span style="width: 22px; height: 22px; min-width: 22px; border-radius: 50%; background: #e04438; color: #ffffff; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; line-height: 1;">
              ${remainingCount}
            </span>
          </div>
        </div>

        <!-- Các nút hành động -->
        <div style="display: flex; justify-content: center; gap: 14px; flex-wrap: wrap;">
          ${remainingCount > 0 ? `
            <button type="button" class="btn-3d-primary" id="btnRestartPractice" style="padding: 11px 26px; font-size: 15px;">
              Luyện Tiếp Lượt Mới
            </button>
          ` : ''}

          <button type="button" class="btn-3d-secondary" id="btnBackToMistakesListSummary" style="padding: 11px 24px; font-size: 15px;">
            Quay Lại Danh Sách Từ Sai
          </button>
        </div>
      </div>
    `;

    // Luyện tiếp lượt mới: cùng số câu, lấy lại các từ còn sai (start() lọc theo từ điển)
    this.container.querySelector('#btnRestartPractice')?.addEventListener('click', () => {
      this.start(this.activeMistakes(), this.session?.config.count || 10);
    });

    this.container.querySelector('#btnBackToMistakesListSummary')?.addEventListener('click', () => {
      if (this.onBackToList) this.onBackToList();
    });
  }
}

/**
 * MistakesPageApp: Quản lý tổng thể trang Sổ Từ Sai và chuyển đổi giữa 2 View
 */
class MistakesPageApp {
  constructor() {
    this.allWords = [];
    this.wordsMap = new Map();
    this.vocabularyFailed = false;
    this.practiceRunner = null;
    this.selectedCount = 10;
    this.btnExit = document.getElementById('btnExitPractice');

    this.init();
  }

  async init() {
    updateHeaderStats();
    await this.loadData();
    this.setupPracticeRunner();
    this.bindEvents();

    // Kiểm tra xem có phiên ôn luyện đang dang dở không (lưu tiến độ khi sang trang khác)
    const hasRestored = this.tryRestorePracticeSession();
    if (!hasRestored) {
      this.showListView();
    }
  }

  async loadData() {
    this.allWords = await getVocabularyWords();
    this.vocabularyFailed = this.allWords.length === 0;
    this.wordsMap.clear();
    this.allWords.forEach(w => {
      this.wordsMap.set(w.id, w);
    });
  }

  setupPracticeRunner() {
    const practiceContainer = document.getElementById('mistakesPracticeContainer');
    if (!practiceContainer || this.vocabularyFailed) return;

    this.practiceRunner = new MistakePracticeRunner(practiceContainer, this.allWords, {
      onStateChange: (state) => {
        savedPractice.save(state);
        this.setExitButtonVisible(true);
      },
      onComplete: () => {
        // Lượt ôn đã xong: không khôi phục lại nữa, ẩn nút thoát ở đầu trang
        savedPractice.clear();
        this.setExitButtonVisible(false);
      },
      onEmpty: () => this.showListView(),
      onBackToList: () => this.showListView()
    });
  }

  setExitButtonVisible(visible) {
    if (this.btnExit) this.btnExit.style.display = visible ? 'inline-flex' : 'none';
  }

  bindEvents() {
    // Setup chọn số lượng câu hỏi (mặc định luôn là 10 câu)
    this.selectedCount = 10;

    const countChips = document.querySelectorAll('#mistakeCountSelector .chip-btn');
    countChips.forEach(chip => {
      chip.classList.toggle('active', chip.dataset.count === '10');
      chip.addEventListener('click', () => {
        countChips.forEach(b => b.classList.remove('active'));
        chip.classList.add('active');
        this.selectedCount = parseInt(chip.dataset.count, 10) || 10;
      });
    });

    // Nút bắt đầu Luyện Lại
    const btnPractice = document.getElementById('btnPracticeMistakes');
    if (btnPractice) {
      btnPractice.addEventListener('click', () => {
        this.startPracticeSession();
      });
    }

    // Nút thoát khỏi phiên ôn luyện quay lại danh sách
    if (this.btnExit) {
      this.btnExit.addEventListener('click', () => {
        savedPractice.clear();
        this.showListView();
      });
    }

    // Lắng nghe cập nhật word progress từ test hoặc cloud
    eventBus.on(EVENTS.WORD_PROGRESS_UPDATED, () => {
      updateHeaderStats();
      this.renderList();
    });

    eventBus.on(EVENTS.AUTH_STATE_CHANGED, () => {
      updateHeaderStats();
      this.renderList();
    });

    // Đồng bộ real-time cross-tab: khi tab test.html ghi sai vào localStorage,
    // trang này tự cập nhật danh sách từ sai mà không cần reload
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEYS.WORD_PROGRESS) {
        updateHeaderStats();
        this.renderList();
      }
    });
  }

  startPracticeSession() {
    if (!this.practiceRunner) return;
    const allMistakes = storage.getAllMistakes();
    // Chỉ luyện các từ thực sự tồn tại trong từ điển
    const activeMistakes = allMistakes.filter(m => !m.isResolved && this.wordsMap.has(m.id));

    if (activeMistakes.length === 0) return;

    this.showPracticeView();
    this.practiceRunner.start(activeMistakes, this.selectedCount || 10);
  }

  tryRestorePracticeSession() {
    // Không tải được từ điển: giữ nguyên lượt đang dở để lần sau khôi phục
    if (!this.practiceRunner) return false;

    const saved = savedPractice.load();
    if (!saved) return false;

    this.showPracticeView();
    this.setExitButtonVisible(true);
    let ok = false;
    try {
      ok = this.practiceRunner.restore(saved);
    } catch (e) {
      console.warn('Error restoring mistake practice session:', e);
    }
    if (!ok) savedPractice.clear();
    return ok;
  }

  showListView() {
    const listView = document.getElementById('mistakesListView');
    const practiceView = document.getElementById('mistakesPracticeView');
    const pageTitle = document.getElementById('mistakesPageTitle');

    if (listView) listView.style.display = 'block';
    if (practiceView) practiceView.style.display = 'none';
    if (pageTitle) pageTitle.textContent = 'Danh Sách Từ Sai';
    this.setExitButtonVisible(true);

    // Mặc định luôn là 10 câu
    this.selectedCount = 10;
    const countChips = document.querySelectorAll('#mistakeCountSelector .chip-btn');
    countChips.forEach(chip => {
      chip.classList.toggle('active', chip.dataset.count === '10');
    });

    updateHeaderStats();
    this.renderList();
  }

  showPracticeView() {
    const listView = document.getElementById('mistakesListView');
    const practiceView = document.getElementById('mistakesPracticeView');
    const pageTitle = document.getElementById('mistakesPageTitle');

    if (listView) listView.style.display = 'none';
    if (practiceView) practiceView.style.display = 'block';
    if (pageTitle) pageTitle.textContent = 'Ôn Luyện Từ Sai';
  }

  setPracticeButtonEnabled(btnPractice, enabled, title) {
    if (!btnPractice) return;
    btnPractice.style.opacity = enabled ? '1' : '0.5';
    btnPractice.style.cursor = enabled ? 'pointer' : 'not-allowed';
    btnPractice.disabled = !enabled;
    btnPractice.title = title;
  }

  renderList() {
    const grid = document.getElementById('mistakesGrid');
    const countTextEl = document.getElementById('mistakeCountText');
    const btnPractice = document.getElementById('btnPracticeMistakes');
    if (!grid) return;

    // Không tải được từ điển: không thể biết từ nào còn sai → báo lỗi, không báo "danh sách trống"
    if (this.vocabularyFailed) {
      if (countTextEl) countTextEl.textContent = '–';
      this.setPracticeButtonEnabled(btnPractice, false, 'Không tải được dữ liệu từ vựng');
      grid.innerHTML = `
        <div class="mistake-empty-card">
          <div class="mistake-empty-icon" style="color: #c0392b;">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <h3 style="font-size: 22px; color: var(--text-dark); margin-bottom: 8px;">
            Không Tải Được Dữ Liệu Từ Vựng
          </h3>
          <p style="font-size: 15px; color: var(--text-muted); margin-bottom: 24px; line-height: 1.5;">
            Đã có lỗi khi tải từ điển nên chưa thể hiển thị danh sách từ sai. Tiến độ của bạn vẫn được giữ nguyên — hãy kiểm tra kết nối mạng rồi tải lại trang.
          </p>
          <div style="display: flex; justify-content: center; gap: 12px; flex-wrap: wrap;">
            <button type="button" class="btn-3d-primary" id="btnReloadMistakes" style="font-size: 14.5px; padding: 10px 22px;">
              Tải Lại Trang
            </button>
          </div>
        </div>
      `;
      grid.querySelector('#btnReloadMistakes')?.addEventListener('click', () => window.location.reload());
      updateHeaderStats();
      return;
    }

    // Lấy tất cả từ có lỗi sai chưa được khắc phục, chỉ tính từ có trong vocab
    const allMistakes = storage.getAllMistakes();
    const activeMistakes = allMistakes.filter(m => !m.isResolved && this.wordsMap.has(m.id));
    const activeCount = activeMistakes.length;

    // Cập nhật số lượng từ cần luyện (badge trong trang + badge navbar)
    if (countTextEl) {
      countTextEl.textContent = `${activeCount}`;
    }
    // Đồng bộ badge navbar theo đúng số thực tế có trong vocab
    const mistakeNavBadges = document.querySelectorAll('.badge-mistakes-count, #statMistakesCount');
    mistakeNavBadges.forEach(el => {
      el.textContent = activeCount;
      if (el.classList.contains('nav-badge-auto-hide')) {
        el.style.display = activeCount > 0 ? 'inline-flex' : 'none';
      }
    });
    updateHeaderStats();

    // Cập nhật trạng thái nút Luyện Lại
    if (activeCount === 0) {
      this.setPracticeButtonEnabled(btnPractice, false, 'Hiện không có từ nào cần luyện lại');
    } else {
      this.setPracticeButtonEnabled(btnPractice, true, 'Bắt đầu phiên ôn luyện các từ sai ngay');
    }

    // Nếu không có từ sai nào đang cần sửa
    if (activeMistakes.length === 0) {
      grid.innerHTML = `
        <div class="mistake-empty-card">
          <div class="mistake-empty-icon">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          </div>
          <h3 style="font-size: 22px; color: var(--text-dark); margin-bottom: 8px;">
            Danh Sách Từ Sai Đang Trống!
          </h3>
          <p style="font-size: 15px; color: var(--text-muted); margin-bottom: 24px; line-height: 1.5;">
            Tuyệt vời! Bạn không có từ vựng nào cần sửa lại. Hãy tiếp tục học và làm bài kiểm tra nhé!
          </p>
          <div style="display: flex; justify-content: center; gap: 12px; flex-wrap: wrap;">
            <a href="flashcard.html" class="btn-3d-primary" style="font-size: 14.5px; padding: 10px 22px; text-decoration: none;">
              Học Thẻ Nhớ
            </a>
            <a href="test.html" class="btn-3d-secondary" style="font-size: 14.5px; padding: 10px 22px; text-decoration: none;">
              Làm Bài Kiểm Tra
            </a>
          </div>
        </div>
      `;
      return;
    }

    // Sắp xếp: từ sai nhiều nhất lên trước
    activeMistakes.sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0));

    // Render danh sách các thẻ từ sai theo style vocab-card của dictionary.html
    grid.innerHTML = activeMistakes.map(m => {
      const word = this.wordsMap.get(m.id);
      if (!word) return '';

      const posAbbr = word.part_of_speech?.abbr || '';
      const consecutive = m.consecutiveCorrect || 0;

      return `
        <div class="vocab-card" data-id="${word.id}">
          <div>
            <div class="card-header-row">
              <div class="card-badges">
                ${posAbbr ? `<span class="badge-pos">${escapeHtml(posAbbr)}</span>` : ''}
              </div>
              <div class="card-actions">
                <button class="icon-btn btn-speak" data-word="${escapeHtml(word.word)}" title="Phát âm từ vựng">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                  </svg>
                </button>
              </div>
            </div>

            <div class="vocab-word-title">${escapeHtml(word.word)}</div>
            <div class="vocab-vi-meaning">${escapeHtml(word.meaning_vi)}</div>
            <div class="vocab-en-def">${escapeHtml(word.meaning_en)}</div>
          </div>

          <div>
            ${word.example_en ? `
              <div class="vocab-example-box">
                <div class="example-en">“${escapeHtml(word.example_en)}”</div>
                <div class="example-vi"><strong style="color: var(--secondary-blue);">Dịch:</strong> ${escapeHtml(word.example_vi)}</div>
              </div>
            ` : ''}

            <!-- Tiến độ sửa lỗi: Sai X lần & Đúng N/3 lần kiểm tra lại -->
            <div class="mistake-card-footer">
              <span class="badge-wrong-count">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
                Sai ${m.wrongCount || 1} lần
              </span>

              <span class="badge-consecutive-progress">
                Đúng ${consecutive}/${RESOLVE_STREAK} lần kiểm tra
              </span>
            </div>

            ${word.topic ? `
              <div class="card-topic-tag" style="margin-top: 10px;">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align: -1px; margin-right: 4px;">
                  <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
                  <line x1="7" y1="7" x2="7.01" y2="7"></line>
                </svg>
                ${escapeHtml(word.topic)}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    // Gắn sự kiện phát âm cho các thẻ
    grid.querySelectorAll('.btn-speak').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const wordText = btn.dataset.word;
        if (wordText) audioPlayer.speak(wordText);
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new MistakesPageApp();
});
