// ==========================================================================
// MYENGLISHLIB - 3D INTERACTIVE FLASHCARD CONTROLLER
// Handles 3D flipping, keyboard navigation, and roadmap flow to tests
// ==========================================================================

import { audioPlayer } from '../shared/audio.js';
import { sfx } from '../shared/sfx.js';
import { escapeHtml } from '../utils/sanitize.js';
import { storage } from '../core/storage.js';
import { starBurst } from '../components/particles.js';
import { SRS_STAGE_KEY } from '../core/practice/flashcard-resume.js';
import { flashcardOutcome } from '../core/practice/flashcard-view.js';
import { flashcardCompletionAction } from '../core/practice/flashcard-completion.js';
import { ICONS } from '../utils/icons.js';

// Sau mỗi lần chấm/chuyển thẻ, bỏ qua thao tác trong khoảng ngắn này: nút của thẻ kế hiện
// đúng chỗ cũ nên cú chạm đúp sẽ chấm luôn thẻ chưa xem (cùng cách với notification-modal.js).
const CARD_INPUT_GUARD_MS = 300;

export class FlashcardController {
  /**
   * @param {{ onPickStage?: () => void, getDueCount?: () => number }} [opts]
   *   onPickStage: nút "Chọn Chặng" ở trạng thái trống; getDueCount: số từ còn đến hạn (màn hoàn thành Ôn Hôm Nay)
   */
  constructor(containerElement, onProgressChange, { onPickStage = null, getDueCount = null } = {}) {
    this.container = containerElement;
    this.onProgressChange = onProgressChange;
    this.onPickStage = onPickStage;
    this.getDueCount = getDueCount;
    this.wordsList = [];
    this.currentIndex = 0;
    this.isFlipped = false;
    this.isCompleted = false;
    this.currentStage = '1';
    this._keyHandler = null;
    this._ignoreInputUntil = 0;
    this._viewCounted = false;   // thẻ đang hiện đã ghi 'view' chưa (reset mỗi lần vẽ thẻ)
    this.bindKeyboardShortcuts();
  }

  destroy() {
    if (this._keyHandler) {
      document.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }
  }

  setWords(words, stage = '1', initialIndex = 0, isCompleted = false) {
    this.wordsList = words || [];
    this.currentStage = String(stage);
    this.isFlipped = false;

    const parsedIdx = parseInt(initialIndex, 10);
    const validIdx = (!isNaN(parsedIdx) && parsedIdx >= 0 && parsedIdx < this.wordsList.length)
      ? parsedIdx
      : 0;

    this.currentIndex = validIdx;
    this.isCompleted = !!isCompleted;

    if (this.isCompleted && this.wordsList.length > 0) {
      this.currentIndex = this.wordsList.length - 1;
      this.showStageCompletion();
    } else {
      this.render();
    }
  }

  /** Thay danh sách mà không đổi thẻ đang xem: giữ vị trí, mặt đang lật và lượt 'view' đã ghi. */
  replaceWords(words) {
    this.wordsList = words || [];
    if (this.currentIndex >= this.wordsList.length) this.currentIndex = Math.max(0, this.wordsList.length - 1);
    const viewCounted = this._viewCounted;
    this.render();
    this._viewCounted = viewCounted;
  }

  notifyProgress() {
    if (typeof this.onProgressChange === 'function') {
      this.onProgressChange({
        stage: this.currentStage,
        currentIndex: this.currentIndex,
        isCompleted: this.isCompleted
      });
    }
  }

  resetProgress() {
    this.currentIndex = 0;
    this.isFlipped = false;
    this.isCompleted = false;
    this.render();
    this.notifyProgress();
  }

  getCurrentWord() {
    return this.wordsList[this.currentIndex] || null;
  }

  flipCard() {
    if (this.isCompleted || !this.getCurrentWord()) return;   // màn hoàn thành / trống không có thẻ để lật
    this.isFlipped = !this.isFlipped;
    sfx.key();
    // Thẻ chỉ tính khi người học thấy mặt sau (lần lật đầu của thẻ này); lướt qua thẻ úp không ghi gì
    const outcome = flashcardOutcome('flip', { showingBack: this.isFlipped, viewCounted: this._viewCounted });
    if (this.recordCard(this.getCurrentWord(), outcome)) this._viewCounted = true;
    const flipper = this.container.querySelector('.card-flipper');
    if (flipper) {
      if (this.isFlipped) {
        flipper.classList.add('flipped');
      } else {
        flipper.classList.remove('flipped');
      }
    }
  }

  /** Chấm thẻ hiện tại (Chưa thuộc / Đã thuộc) rồi sang thẻ sau; "Đã thuộc" có tiếng "ting" */
  rateCard(word, remembered) {
    // Màn hoàn thành không có thẻ: phím 1/2 không được chấm lại từ cuối
    if (!word || this.isCompleted || !this.acceptCardInput()) return;
    this.recordCard(word, flashcardOutcome(remembered ? 'remembered' : 'forgot'), { source: 'flashcard' });
    if (remembered) {
      sfx.hit();
      starBurst(this.container.querySelector('#btnSrsRemembered'));   // trước khi vẽ thẻ kế (nút còn trên màn)
    }
    this.goNext();
  }

  /** Ghi outcome (của flashcardOutcome) vào tiến độ của từ; null thì bỏ qua. true khi đã ghi. */
  recordCard(word, outcome, details) {
    if (!word || !outcome) return false;
    try {
      storage.recordWordInteraction(word.id, outcome, details);
      return true;
    } catch (e) {
      console.warn('[Flashcard] Lỗi recordWordInteraction:', e);
      return false;
    }
  }

  /** false khi thao tác đến quá sát lần chấm/chuyển thẻ trước (chạm đúp); true thì mở khoá lượt kế. */
  acceptCardInput() {
    const now = Date.now();
    if (now < this._ignoreInputUntil) return false;
    this._ignoreInputUntil = now + CARD_INPUT_GUARD_MS;
    return true;
  }

  nextCard() {
    if (!this.acceptCardInput()) return;
    this.goNext();
  }

  goNext() {
    if (this.currentIndex < this.wordsList.length - 1) {
      this.currentIndex++;
      this.isFlipped = false;
      this.isCompleted = false;
      this.render();
      this.notifyProgress();
    } else {
      this.isCompleted = true;
      this.showStageCompletion();
      this.notifyProgress();
    }
  }

  prevCard() {
    if (this.currentIndex > 0 && this.acceptCardInput()) {
      this.currentIndex--;
      this.isFlipped = false;
      this.isCompleted = false;
      this.render();
      this.notifyProgress();
    }
  }

  bindKeyboardShortcuts() {
    // Remove previous handler to prevent leaks on re-instantiation
    if (this._keyHandler) {
      document.removeEventListener('keydown', this._keyHandler);
    }

    this._keyHandler = (e) => {
      // Only active if flashcard tab is visible
      if (this.container.offsetParent === null) return;

      if (e.code === 'Space') {
        e.preventDefault();
        this.flipCard();
      } else if (e.code === 'ArrowRight') {
        this.nextCard();
      } else if (e.code === 'ArrowLeft') {
        this.prevCard();
      } else if (e.code === 'KeyP') {
        const word = this.getCurrentWord();
        if (word) audioPlayer.speak(word.word);
      } else if (e.code === 'Digit1' || e.code === 'Numpad1') {
        this.rateCard(this.getCurrentWord(), false);
      } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
        this.rateCard(this.getCurrentWord(), true);
      }
    };

    document.addEventListener('keydown', this._keyHandler);
  }

  showStageCompletion() {
    // Ôn Hôm Nay không phải một chặng: chữ theo ngữ cảnh ôn, nút kiểm tra mở bài ôn từ đến hạn như banner ở Tiến Trình
    const isReview = this.currentStage === SRS_STAGE_KEY;
    // Ôn Hôm Nay: chấm xong thì từ hết đến hạn → hết từ thì nút chính về Tiến Trình (flashcard-completion.js)
    const stillDue = isReview ? Number(this.getDueCount?.()) || 0 : 0;
    const action = flashcardCompletionAction(this.currentStage, stillDue);
    const desc = isReview
      ? (stillDue > 0
        ? `Còn <strong>${stillDue}</strong> từ đến hạn chưa chấm. Làm <strong>Bài Kiểm Tra</strong> để ôn nốt nhé!`
        : `Bạn đã ôn hết <strong>${this.wordsList.length}</strong> từ đến hạn hôm nay.`)
      : `Bạn đã xem hết <strong>${this.wordsList.length}</strong> thẻ của <strong>Chặng ${escapeHtml(this.currentStage)}</strong>.<br>
          Làm <strong>Bài Kiểm Tra</strong> để củng cố nhé!`;
    const restartLabel = isReview ? 'Ôn Lại Từ Đầu' : 'Học Lại Chặng Này Từ Đầu';
    this.container.innerHTML = `
      <div class="flashcard-completion-card">
        <div class="completion-icon-wrapper">
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
            <polyline points="22 4 12 14.01 9 11.01"></polyline>
          </svg>
        </div>
        <h3 class="completion-title">Tuyệt Vời! Đã Hoàn Thành Thẻ Ghi Nhớ</h3>
        <p class="completion-desc">
          ${desc}
        </p>

        <div class="completion-actions-container">
          <a href="${action.href}" class="btn-3d-primary completion-btn-main" id="btnFlashcardCompletionMain">
            ${action.kind === 'test' ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>' : ''}
            ${action.label}
          </a>

          <div>
            <button type="button" class="btn-text-restart" id="btnRestartFlashcard">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
              ${restartLabel}
            </button>
          </div>
        </div>
      </div>
    `;

    this.container.querySelector('#btnRestartFlashcard')?.addEventListener('click', () => {
      this.resetProgress();
    });
  }

  render() {
    const word = this.getCurrentWord();
    if (!word) {
      // Trạng thái trống dùng chung (.empty-state, style guide §6); nút mở ô chọn chặng do trang truyền vào
      const isReview = this.currentStage === SRS_STAGE_KEY;
      this.container.innerHTML = `
        <div class="empty-state">
          ${isReview ? `<div class="empty-state-icon is-success" aria-hidden="true">${ICONS.checkCircle(44)}</div>` : ''}
          <h3 class="empty-state-title">${isReview ? 'Hôm Nay Không Có Từ Cần Ôn' : 'Chặng Này Chưa Có Từ'}</h3>
          <p class="empty-state-text">${isReview ? 'Chọn một chặng để học từ mới.' : 'Chọn chặng khác.'}</p>
          ${this.onPickStage ? `
          <div class="empty-state-actions">
            <button type="button" class="btn-3d-primary" id="btnPickStage">Chọn Chặng</button>
          </div>` : ''}
        </div>
      `;
      this.container.querySelector('#btnPickStage')?.addEventListener('click', (e) => {
        e.stopPropagation();   // cú click này không được tính là "bấm ra ngoài" làm đóng menu vừa mở
        this.onPickStage();
      });
      return;
    }

    // Vẽ thẻ không ghi gì: 'view' chỉ ghi khi lật sang mặt sau (flipCard, flashcard-view.js)
    this._viewCounted = false;

    const progressPercent = Math.round(((this.currentIndex + 1) / this.wordsList.length) * 100);
    const isLastCard = this.currentIndex === this.wordsList.length - 1;

    this.container.innerHTML = `
      <div class="flashcard-mode-container">
        <!-- Progress Row -->
        <div class="flashcard-progress-row">
          <span class="flashcard-progress-count">Thẻ số ${this.currentIndex + 1} / ${this.wordsList.length}</span>
          <div class="progress-bar">
            <div class="progress-bar-fill" style="width: ${progressPercent}%"></div>
          </div>
          <span class="flashcard-progress-percent">${progressPercent}%</span>
        </div>

        <!-- 3D Card Scene -->
        <div class="card-scene" id="flashcardElement">
          <div class="card-flipper ${this.isFlipped ? 'flipped' : ''}">
            
            <!-- Mặt Trước (Front) -->
            <div class="card-face front">
              <div class="card-face-badge">
                <span class="badge-level ${escapeHtml(word.level).toLowerCase()}">${escapeHtml(word.cambridge_tier)}</span>
              </div>
              <button class="icon-btn card-face-audio" id="btnAudioFront" title="Phát âm từ vựng">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
              </button>

              <div class="flashcard-big-word">${escapeHtml(word.word)}</div>
              <div class="flashcard-pos-text">${escapeHtml(word.part_of_speech.vi)} • ${escapeHtml(word.topic)}</div>

              <div class="flashcard-flip-prompt">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"></path><path d="M16 21h5v-5"></path></svg>
                <span>Chạm vào thẻ<span class="flashcard-key-hint"> hoặc nhấn Space</span> để xem nghĩa</span>
              </div>
            </div>

            <!-- Mặt Sau (Back) -->
            <div class="card-face back">
              <div class="card-face-badge">
                <span class="badge-level ${escapeHtml(word.level).toLowerCase()}">${escapeHtml(word.level)}</span>
              </div>
              <button class="icon-btn card-face-audio" id="btnAudioBack" title="Phát âm lại">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
              </button>

              <div class="flashcard-vi-title">${escapeHtml(word.meaning_vi)}</div>
              <div class="flashcard-en-def">${escapeHtml(word.meaning_en)}</div>

              <div class="flashcard-example-quote">
                <p>"${escapeHtml(word.example_en)}"</p>
                <span><strong>Dịch:</strong> ${escapeHtml(word.example_vi)}</span>
              </div>

              <div class="flashcard-flip-prompt">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"></polyline></svg>
                Chạm vào thẻ để lật lại
              </div>
            </div>

          </div>
        </div>

        <!-- Một hàng dưới thẻ: Quay Lại · Chưa Nhớ · Đã Nhớ · Tiếp Theo (Kiểm Tra ở thẻ cuối). Nút chấm SRS Leitner chỉ bấm được khi thẻ đã lật -->
        <div class="flashcard-controls">
          <button class="btn-3d-secondary btn-card-nav" id="btnPrevCard" ${this.currentIndex === 0 ? 'disabled' : ''}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"></polyline></svg>
            Quay Lại
          </button>

          <div class="flashcard-srs-actions">
            <button type="button" class="btn-srs-rate btn-srs-forgot" id="btnSrsForgot" title="Chưa nhớ: từ sẽ quay lại ôn sau 1 ngày (phím 1)">
              Chưa Nhớ<span class="flashcard-key-hint"> (1)</span>
            </button>
            <button type="button" class="btn-srs-rate btn-srs-remembered" id="btnSrsRemembered" title="Đã nhớ: ôn lại theo lịch, khoảng cách giãn dần khi bạn nhớ đúng hạn (phím 2)">
              Đã Nhớ<span class="flashcard-key-hint"> (2)</span>
            </button>
          </div>

          ${isLastCard ? `
            <button class="btn-3d-green btn-card-nav btn-finish-stage" id="btnNextCard">
              ${this.currentStage === SRS_STAGE_KEY ? 'Hoàn Thành' : 'Kiểm Tra'}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
          ` : `
            <button class="btn-3d-secondary btn-card-nav" id="btnNextCard">
              Tiếp Theo
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
          `}
        </div>
      </div>
    `;

    // Bind events
    const cardScene = this.container.querySelector('#flashcardElement');
    cardScene?.addEventListener('click', (e) => {
      if (e.target.closest('.icon-btn') || e.target.closest('.btn-srs-rate')) return;
      this.flipCard();
    });

    this.container.querySelector('#btnSrsForgot')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.rateCard(word, false);
    });

    this.container.querySelector('#btnSrsRemembered')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.rateCard(word, true);
    });

    const btnAudioFront = this.container.querySelector('#btnAudioFront');
    if (btnAudioFront) {
      btnAudioFront.addEventListener('click', (e) => {
        e.stopPropagation();
        audioPlayer.speak(word.word);
      });
    }

    const btnAudioBack = this.container.querySelector('#btnAudioBack');
    if (btnAudioBack) {
      btnAudioBack.addEventListener('click', (e) => {
        e.stopPropagation();
        audioPlayer.speak(word.example_en || word.word);
      });
    }


    this.container.querySelector('#btnPrevCard')?.addEventListener('click', () => this.prevCard());
    this.container.querySelector('#btnNextCard')?.addEventListener('click', () => this.nextCard());
  }
}
