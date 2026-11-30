// ==========================================================================
// MOCHI ENGLISH - FLASHCARD PAGE CONTROLLER
// Manages flashcard.html: Stage selection, 3D flipping, Audio, Progress, State persistence
// ==========================================================================

import { audioPlayer } from '../shared/audio.js';
import { storage, updateHeaderStats } from '../core/storage.js';
import { FlashcardController } from '../engines/flashcard.js';
import { getStage, visibleStages, wordsInStage, stageWordCounts, stageParam } from '../core/practice/stages.js';
import { getVocabularyWords } from '../utils/data-loader.js';
import { escapeHtml } from '../utils/sanitize.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { showNotificationModal } from '../components/notification-modal.js';
import { SRS_STAGE_KEY, flashcardStartPosition, keepsFlashcardProgress, refreshDueList } from '../core/practice/flashcard-resume.js';

// Thẻ nhớ không có chế độ 'all': thiếu hoặc sai chặng → Chặng 1.
const DEFAULT_FLASHCARD_STAGE = 1;

const FLASHCARD_STORAGE_KEY = 'myenglishlib_flashcard_state';

function getStoredFlashcardState() {
  try {
    const raw = localStorage.getItem(FLASHCARD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch (e) {
    console.warn('Unable to load flashcard state from localStorage:', e);
  }
  return null;
}

function setStoredFlashcardState(state) {
  try {
    localStorage.setItem(FLASHCARD_STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Unable to save flashcard state to localStorage:', e);
  }
}

class FlashcardPageApp {
  constructor() {
    this.allWords = [];
    this.currentWords = [];
    this.currentStage = '1'; // Mặc định Chặng 1
    this.flashcardController = null;

    this.flashcardState = getStoredFlashcardState() || {
      version: 1,
      lastStage: '1',
      stages: {}
    };
    if (!this.flashcardState.stages || typeof this.flashcardState.stages !== 'object') {
      this.flashcardState.stages = {};
    }

    this.init();
  }

  async init() {
    updateHeaderStats();
    this.checkUrlParams();
    await this.loadData();
    this.populateStageSelector();
    this.initFlashcard();
  }

  checkUrlParams() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'srs' || params.get('filter') === 'due') {
      this.currentStage = 'srs';
      return;
    }
    const paramStage = getStage(params.get('stage'));
    if (paramStage) {
      this.currentStage = String(paramStage.stage);
    } else {
      // Khôi phục chặng gần nhất nếu có trong localStorage
      const savedStage = getStage(this.flashcardState.lastStage);
      this.currentStage = String(savedStage ? savedStage.stage : DEFAULT_FLASHCARD_STAGE);
    }
  }

  saveCurrentProgress(stage, currentIndex, isCompleted) {
    const stgKey = String(stage);
    // Ôn Hôm Nay không lưu vị trí: danh sách đến hạn đổi sau mỗi lần chấm (flashcard-resume.js)
    if (!keepsFlashcardProgress(stgKey)) return;
    this.flashcardState.lastStage = stgKey;
    if (!this.flashcardState.stages) this.flashcardState.stages = {};

    this.flashcardState.stages[stgKey] = {
      currentIndex: Math.max(0, parseInt(currentIndex, 10) || 0),
      isCompleted: !!isCompleted,
      timestamp: Date.now()
    };
    this.flashcardState.timestamp = Date.now();
    setStoredFlashcardState(this.flashcardState);
  }

  async loadData() {
    this.allWords = await getVocabularyWords();
    if (!this.allWords || this.allWords.length === 0) {
      showNotificationModal({
        title: 'Không thể tải từ vựng thẻ nhớ',
        message: 'Không tải được từ vựng. Kiểm tra mạng rồi thử lại.',
        type: 'error',
        confirmText: 'Tải lại trang',
        onConfirm: () => window.location.reload()
      });
    }
    // Link tới chặng chưa mở (A2 Nâng Cao trước khi mở quà) → Chặng 1
    if (this.currentStage !== 'srs' && !visibleStages(this.allWords).some(s => String(s.stage) === this.currentStage)) {
      this.currentStage = String(DEFAULT_FLASHCARD_STAGE);
      this.syncUrlToStage();
    }
  }

  populateStageSelector() {
    const select = document.getElementById('selectFlashcardStage');
    if (!select) return;

    const srsOption = `<option value="srs">${this.srsOptionLabel()}</option>`;

    const counts = stageWordCounts(this.allWords);
    const stagesOptions = visibleStages(this.allWords).map(stg => `
      <option value="${stg.stage}">${escapeHtml(stg.title)} (${counts.get(stg.stage) ?? 0} từ)</option>
    `).join('');

    select.innerHTML = srsOption + stagesOptions;

    select.value = this.currentStage;
    select.dispatchEvent(new Event('updateCustomSelect'));

    select.addEventListener('change', (e) => {
      this.currentStage = e.target.value;
      if (this.currentStage !== 'srs') {
        this.flashcardState.lastStage = this.currentStage;
        setStoredFlashcardState(this.flashcardState);
      }
      this.syncUrlToStage();
      this.filterWordsAndReload();
    });
  }

  srsOptionLabel() {
    return `Ôn Hôm Nay (${storage.getDueReviewCount()} từ đến hạn)`;
  }

  updateCountBadge() {
    const badge = document.getElementById('flashcardStageBadge');
    if (badge) badge.textContent = `${this.currentWords.length} từ vựng`;
  }

  /**
   * Đăng nhập / sync xong: cloud có thể thêm hoặc bớt từ đến hạn. Chỉ áp dụng cho Ôn Hôm Nay, và không
   * úp lại thẻ đang lật: refreshDueList giữ thẻ đang xem, chỉ thay phần phía sau (flashcard-resume.js).
   */
  refreshDueReview() {
    const select = document.getElementById('selectFlashcardStage');
    const srsOpt = select?.querySelector('option[value="srs"]');
    if (srsOpt) {
      srsOpt.textContent = this.srsOptionLabel();
      select.dispatchEvent(new Event('updateCustomSelect'));
    }

    const c = this.flashcardController;
    if (this.currentStage !== SRS_STAGE_KEY || !c || !this.allWords?.length) return;
    if (c.isCompleted) { c.showStageCompletion(); return; }   // nút chính đọc lại số từ còn đến hạn

    const fresh = storage.filterWordsByStatus([...this.allWords], 'due');
    const r = refreshDueList(this.currentWords.map(w => w.id), fresh.map(w => w.id),
      { index: c.currentIndex, flipped: c.isFlipped, completed: c.isCompleted });
    if (!r.changed) return;

    const byId = new Map(this.allWords.map(w => [w.id, w]));
    this.currentWords = r.ids.map(id => byId.get(id)).filter(Boolean);
    this.updateCountBadge();
    if (r.restart) c.setWords(this.currentWords, SRS_STAGE_KEY, 0, false);
    else c.replaceWords(this.currentWords);
  }

  /** Ghi chặng đang chọn vào URL (không thêm lịch sử) để F5 / chia sẻ link mở đúng chặng đó. */
  syncUrlToStage() {
    const url = new URL(window.location.href);
    ['mode', 'filter', 'stage'].forEach(k => url.searchParams.delete(k));
    if (this.currentStage === 'srs') url.searchParams.set('mode', 'srs');
    else url.searchParams.set('stage', stageParam(this.currentStage) ?? this.currentStage);
    history.replaceState(history.state, '', url);
  }

  filterWordsAndReload() {
    let list = [...this.allWords];

    if (this.currentStage === 'srs') {
      list = storage.filterWordsByStatus(list, 'due');
    } else {
      // Lọc theo Chặng đã chọn (1..TOTAL_STAGES)
      const stageObj = getStage(this.currentStage) ?? getStage(DEFAULT_FLASHCARD_STAGE);
      list = wordsInStage(list, stageObj.stage);
    }

    this.currentWords = list;

    this.updateCountBadge();

    if (this.flashcardController) {
      const savedStageData = this.flashcardState.stages?.[this.currentStage];
      const start = flashcardStartPosition(this.currentStage, savedStageData, this.currentWords.length);

      this.flashcardController.setWords(this.currentWords, this.currentStage, start.index, start.isCompleted);
    }
  }

  initFlashcard() {
    const container = document.getElementById('flashcardContainer');
    if (!container) return;

    this.flashcardController = new FlashcardController(container, (info) => {
      this.saveCurrentProgress(info.stage, info.currentIndex, info.isCompleted);
    }, {
      getDueCount: () => storage.getDueReviewCount(),
      // Trạng thái trống → mở ô chọn chặng (dropdown tuỳ biến của custom-select.js)
      onPickStage: () => {
        const toggle = document.querySelector('.flashcard-controls-panel .custom-dropdown-toggle');
        if (toggle) { toggle.click(); toggle.focus(); }
        else document.getElementById('selectFlashcardStage')?.focus();
      }
    });

    this.filterWordsAndReload();
  }
}

function bootFlashcardPage() {
  const app = new FlashcardPageApp();

  // Auth + cloud sync xong: cập nhật số liệu header; Ôn Hôm Nay lọc lại từ đến hạn mà không úp thẻ
  // đang lật (chặng có danh sách cố định nên không vẽ lại).
  eventBus.on(EVENTS.AUTH_STATE_CHANGED, () => {
    updateHeaderStats();
    app.refreshDueReview();
  });

  // Chấm "Chưa Nhớ" thêm từ vào Sổ từ sai: cập nhật ngay số trên nav "Từ Sai"
  eventBus.on(EVENTS.WORD_PROGRESS_UPDATED, () => {
    updateHeaderStats();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootFlashcardPage);
} else {
  bootFlashcardPage();
}
