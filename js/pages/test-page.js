// ==========================================================================
// MYENGLISHLIB - TEST SETUP & EXECUTION PAGE CONTROLLER
// Direct single-page test runner for Quiz, Scramble, and Fill-Blank
// ==========================================================================

import { storage, updateHeaderStats } from '../core/storage.js';
import { getStages, stageWordCounts } from '../core/practice/stages.js';
import {
  parseSetup, parseCount, selectWords, resolveCount, scopeBadgeText, statusSuffix,
  statusHelp, isRankedWordRain, isDifferentTestRequest, setupToSearch
} from '../core/practice/setup.js';
import { getVocabularyWords } from '../utils/data-loader.js';
import { escapeHtml } from '../utils/sanitize.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { QuizController } from '../engines/quiz.js';
import { ScrambleEngine } from '../engines/scramble.js';
import { FillBlankEngine } from '../engines/fill-blank.js';
import { WordRainEngine } from '../engines/word-rain.js';
import { MatchGameEngine } from '../engines/match-game.js';
import { isRankedMatch, normalizeMatchMode, MATCH_MODES, MATCH_MODE_LABELS } from '../core/practice/match-rules.js';
import { authManager } from '../core/auth.js';
import { DuelLobby } from '../engines/duel-lobby.js';
import { showNotificationModal, showToast } from '../components/notification-modal.js';
import { mountAutoAdvanceSwitch } from '../components/auto-advance.js';
import { TOTAL_STAGES, CHECKPOINT_QUESTION_COUNT, DEFAULT_QUESTION_COUNT } from '../core/progress/policy.js';

/** Đánh dấu nút đang chọn trong một nhóm: class active + aria-checked (nhóm là role=radiogroup) */
function markActive(buttons, isActive) {
  buttons.forEach(btn => {
    const on = isActive(btn);
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}

const capitalize = (t) => t.charAt(0).toUpperCase() + t.slice(1);

const MAX_ACTIVE_TEST_CHARS = 200000; // ~200 KB: trên mức này không lưu bài dở

class TestPageApp {
  constructor() {
    this.allWords = [];
    this.currentType = 'quiz';      // 'quiz' | 'scramble' | 'fill-blank' | 'word-rain' | 'match'
    this.currentStatus = 'all';    // Trạng thái học: 'all', 'due', 'learned', 'unlearned', 'mistakes'
    this.currentStage = 'all';     // Lộ trình bài học
    this.currentCount = DEFAULT_QUESTION_COUNT; // Số lượng câu hỏi
    this.currentSubmode = 'mixed';  // Dạng luyện phụ
    this.isCheckpoint = false;     // Chế độ Checkpoint chặng (ngưỡng 80%)
    this.currentEngine = null;

    this.submodesConfig = {
      quiz: {
        typeDesc: 'Chọn nghĩa đúng trong 4 đáp án.',
        label: 'Kiểu Hỏi',
        desc: 'Anh → Việt, Việt → Anh, hoặc xen kẽ',
        btnText: 'Bắt Đầu Trắc Nghiệm',
        unit: 'câu trắc nghiệm',
        modes: [
          { mode: 'mixed', label: 'Xen kẽ' },
          { mode: 'en_to_vi', label: 'Anh ➔ Việt' },
          { mode: 'vi_to_en', label: 'Việt ➔ Anh' }
        ]
      },
      scramble: {
        typeDesc: 'Sắp xếp các từ thành câu ví dụ hoàn chỉnh.',
        label: 'Kiểu Hỏi',
        desc: 'Anh → Việt, Việt → Anh, hoặc xen kẽ',
        btnText: 'Bắt Đầu Ghép Câu',
        unit: 'câu ghép',
        modes: [
          { mode: 'mixed', label: 'Xen kẽ' },
          { mode: 'vi_to_en', label: 'Việt ➔ Anh' },
          { mode: 'en_to_vi', label: 'Anh ➔ Việt' }
        ]
      },
      'fill-blank': {
        typeDesc: 'Chọn từ đúng điền vào chỗ trống.',
        label: 'Kiểu Hỏi',
        desc: 'Mỗi câu có 4 đáp án A, B, C, D',
        btnText: 'Bắt Đầu Điền Từ',
        unit: 'câu hỏi điền từ',
        modes: [
          { mode: '4choices', label: 'Trắc nghiệm 4 lựa chọn (A, B, C, D)' }
        ]
      },
      'word-rain': {
        typeDesc: 'Gõ từ tiếng Anh trước khi nghĩa chạm đáy. Mỗi lượt 2 phút.',
        label: 'Chế Độ',
        desc: 'Chơi một mình hoặc cùng người khác',
        btnText: 'Bắt Đầu Mưa Từ',
        unit: 'từ',
        modes: [
          { mode: 'solo', label: 'Một Mình' },
          { mode: 'duel', label: 'Chung 2 Người' }
        ]
      },
      match: {
        typeDesc: 'Chạm hai thẻ cùng nghĩa để ghép. Mỗi lượt 60 giây; dọn sạch bàn hoặc ghép đúng 5 cặp liên tiếp được thêm 5 giây.',
        label: 'Chế Độ',
        desc: '',
        btnText: 'Bắt Đầu Ghép Cặp',
        unit: 'từ',
        modes: MATCH_MODES.map(mode => ({ mode, label: MATCH_MODE_LABELS[mode] }))
      }
    };

    this.init();
  }

  async init() {
    mountAutoAdvanceSwitch(document.getElementById('autoAdvanceSlot'));
    this.updateHeaderStats();
    this.checkUrlParams();
    this.populateSetupControls();
    this.renderSubmodes();
    this.bindEvents();
    this.updateLivePreview();
    await this.loadData();
    this.renderStageOptions();
    this.updateLivePreview();

    // Check if an active unfinished test session exists
    if (this.hasActiveUnfinishedTest()) {
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart') === '1' || params.get('autostart') === 'true';

      // Link tới bài khác (kể cả Checkpoint ↔ bài luyện cùng chặng, khác kiểu hỏi) → hỏi trước
      if (isDifferentTestRequest(params, this.getActiveTestData())) {
        // Explicit request for a different test: ask confirmation before canceling active test
        this.showConfirmModal({
          title: 'Bắt Đầu Bài Mới?',
          desc: 'Bài cũ chưa xong. Hủy để bắt đầu bài mới?',
          confirmText: 'Hủy & Bắt Đầu',
          cancelText: 'Tiếp Tục Bài Cũ',
          onConfirm: () => {
            this.clearActiveTest();
            if (autostart) {
              this.startTest();
            } else {
              this.showSetupView();
            }
          },
          onCancel: () => {
            this.tryRestoreActiveTest();
          }
        });
        return;
      }

      // Normal reload (F5) or matching URL: restore directly without annoying popup
      if (this.tryRestoreActiveTest()) {
        return;
      }
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' || params.get('autostart') === 'true') {
      this.startTest();
    }
  }

  updateHeaderStats() {
    updateHeaderStats();
  }

  checkUrlParams() {
    // Checkpoint chỉ hợp lệ khi có chặng cụ thể (parseSetup bỏ qua checkpoint + stage 'all')
    const setup = parseSetup(window.location.search, {
      type: this.currentType,
      status: this.currentStatus,
      stage: this.currentStage,
      count: this.currentCount,
      mode: this.currentSubmode
    });
    this.currentType = setup.type;
    this.currentStatus = setup.status;
    this.currentStage = setup.stage;
    this.currentCount = setup.count;
    this.currentSubmode = setup.mode;
    this.isCheckpoint = setup.isCheckpoint;
  }

  /** Thiết lập hiện tại theo dạng của js/core/practice/setup.js */
  getSetup() {
    return {
      type: this.currentType,
      status: this.currentStatus,
      stage: this.currentStage,
      count: this.currentCount,
      mode: this.currentSubmode,
      isCheckpoint: this.isCheckpoint
    };
  }

  async loadData() {
    this.allWords = await getVocabularyWords();
  }

  renderStageOptions() {
    const stageSelect = document.getElementById('setupTestStage');
    if (!stageSelect) return;

    // currentStage là nguồn đúng (URL / lựa chọn trước); lần render đầu select chỉ có "all"
    const prevValue = String(this.currentStage ?? stageSelect.value ?? "all");

    // Dữ liệu chưa tải xong → chỉ hiện tên chặng, không hiện số từ
    const loaded = this.allWords.length > 0;
    const baseWords = selectWords(this.allWords, {
      type: this.currentType,
      status: this.currentStatus,
      stage: 'all'
    }, {
      filterByStatus: (list, status) => storage.filterWordsByStatus(list, status)
    });
    const counts = stageWordCounts(baseWords);

    const unit = this.currentType === 'scramble' ? 'câu ví dụ' : 'từ vựng';
    const totalStatusText = {
      due: ' cần ôn SRS', learned: ' đã học', unlearned: ' chưa học', mistakes: ' trong sổ sai'
    }[this.currentStatus] || '';
    const stageStatusText = {
      due: ' cần ôn', learned: ' đã học', unlearned: ' chưa học', mistakes: ' trong sổ sai'
    }[this.currentStatus] || '';

    const totalLabel = loaded
      ? `Tất cả ${TOTAL_STAGES} chặng (${baseWords.length} ${unit}${totalStatusText})`
      : `Tất cả ${TOTAL_STAGES} chặng`;

    const optionsHtml = [`<option value="all">${totalLabel}</option>`];

    getStages().forEach(stg => {
      const count = counts.get(stg.stage) || 0;
      const suffix = (this.currentType === 'scramble' ? `${count} câu` : `${count} từ`) + stageStatusText;
      const countPart = loaded ? ` (${suffix})` : '';
      optionsHtml.push(`<option value="${stg.stage}">Chặng ${stg.stage}: ${escapeHtml(stg.badge)}${countPart}</option>`);
    });

    stageSelect.innerHTML = optionsHtml.join('');
    stageSelect.value = prevValue;
    if (!stageSelect.value) {
      stageSelect.value = 'all';
      this.currentStage = 'all';
    }
    this.renderStatusCounts();
  }

  /** Số từ ngay trong nút trạng thái (Cần ôn 24, Từ sai 18…), theo dạng bài + chặng đang chọn */
  renderStatusCounts() {
    const loaded = this.allWords.length > 0;
    document.querySelectorAll('#setupTestStatusGroup [data-status]').forEach(btn => {
      const status = btn.dataset.status;
      let small = btn.querySelector('small');
      if (!loaded || status === 'all') { small?.remove(); return; }
      const n = selectWords(this.allWords, { type: this.currentType, status, stage: this.currentStage }, {
        filterByStatus: (list, s) => storage.filterWordsByStatus(list, s)
      }).length;
      if (!small) { small = document.createElement('small'); btn.append(small); }
      small.textContent = n;
    });
  }

  /** Đồng bộ nút đang chọn của cả bốn nhóm với state hiện tại */
  syncSetupButtons() {
    const q = sel => document.querySelectorAll(sel);
    markActive(q('#setupTestTypeGroup [data-type]'), b => b.dataset.type === this.currentType);
    markActive(q('#setupTestStatusGroup [data-status]'), b => b.dataset.status === this.currentStatus);
    markActive(q('#setupTestCountGroup [data-count]'), b => b.dataset.count === String(this.currentCount));
    markActive(q('#setupTestSubmodeGroup [data-mode]'), b => b.dataset.mode === this.currentSubmode);
  }

  populateSetupControls() {
    this.syncSetupButtons();
    this.renderStageOptions();
  }

  renderSubmodes() {
    const cfg = this.submodesConfig[this.currentType] || this.submodesConfig.quiz;
    const groupEl = document.getElementById('setupTestSubmodeGroup');
    const labelEl = document.getElementById('setupTestSubmodeLabel');
    if (labelEl) labelEl.textContent = cfg.label;
    if (!groupEl) return;

    const validModes = cfg.modes.map(m => m.mode);
    if (!validModes.includes(this.currentSubmode)) {
      this.currentSubmode = validModes[0];
    }

    // Chỉ một lựa chọn (Điền Từ) → ẩn cả hàng
    const field = document.getElementById('setupTestSubmodeField');
    if (field) field.hidden = cfg.modes.length < 2;
    groupEl.setAttribute('aria-label', cfg.label);

    groupEl.innerHTML = cfg.modes.map(m =>
      `<button type="button" role="radio" data-mode="${m.mode}">${escapeHtml(m.label)}</button>`).join('');
    this.syncSetupButtons();

    groupEl.querySelectorAll('[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.currentSubmode = btn.dataset.mode;
        this.syncSetupButtons();
        this.updateLivePreview();
      });
    });
  }

  bindEvents() {
    this.syncSetupButtons();

    // 1. Dạng luyện (quiz | scramble | fill-blank | word-rain)
    document.querySelectorAll('#setupTestTypeGroup [data-type]').forEach(btn => {
      btn.title = this.submodesConfig[btn.dataset.type]?.typeDesc || '';
      btn.addEventListener('click', () => {
        this.currentType = btn.dataset.type;
        this.syncSetupButtons();
        this.isCheckpoint = false; // đổi thiết lập thủ công -> không còn là checkpoint
        this.renderSubmodes();
        this.renderStageOptions();
        this.updateLivePreview();
      });
    });

    // 2. Trạng thái học change
    document.querySelectorAll('#setupTestStatusGroup [data-status]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.currentStatus = btn.dataset.status;
        this.syncSetupButtons();
        this.isCheckpoint = false;
        this.renderStageOptions();
        this.updateLivePreview();
      });
    });

    // 3. Lộ trình bài học change
    const stageSelect = document.getElementById('setupTestStage');
    stageSelect?.addEventListener('change', (e) => {
      this.currentStage = e.target.value;
      this.isCheckpoint = false;
      this.renderStatusCounts();
      this.updateLivePreview();
    });

    // 4. Số lượng câu hỏi
    document.querySelectorAll('#setupTestCountGroup [data-count]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.currentCount = parseCount(btn.dataset.count);
        this.syncSetupButtons();
        this.isCheckpoint = false;
        this.updateLivePreview();
      });
    });

    // 4. Bắt đầu làm bài trực tiếp trên trang test.html
    document.getElementById('btnStartTest')?.addEventListener('click', () => {
      if (this.hasActiveUnfinishedTest()) {
        this.showConfirmModal({
          title: 'Hủy Bài Đang Làm?',
          desc: 'Bài cũ chưa xong. Hủy để bắt đầu bài mới?',
          confirmText: 'Hủy & Bắt Đầu',
          cancelText: 'Tiếp Tục Bài Cũ',
          onConfirm: () => {
            this.clearActiveTest();
            this.startTest();
          },
          onCancel: () => {
            this.tryRestoreActiveTest();
          }
        });
      } else {
        this.startTest();
      }
    });

    // Đổi thiết lập: showSetupView bỏ bài đang làm dở → đang làm/đang chơi thì hỏi trước
    document.getElementById('btnReconfigTest')?.addEventListener('click', () => {
      if (!this.isRunInProgress()) {
        this.showSetupView();
        return;
      }
      const eng = this.currentEngine;
      if (eng?.running && !eng.paused && typeof eng.pause === 'function') eng.pause(); // Mưa Từ một mình
      this.showConfirmModal({
        title: 'Hủy Bài Đang Làm?',
        desc: 'Bài này chưa xong. Hủy để đổi thiết lập?',
        confirmText: 'Hủy & Đổi Thiết Lập',
        cancelText: 'Làm Tiếp',
        onConfirm: () => this.showSetupView()
      });
    });
  }

  /** Bài luyện chưa xong, hoặc mini-game (Mưa Từ, Ghép Cặp, Chơi Chung) đang chạy. */
  isRunInProgress() {
    const eng = this.currentEngine;
    const unfinishedSession = typeof eng?.session?.isFinished === 'function' && !eng.session.isFinished();
    return unfinishedSession || this.hasActiveUnfinishedTest() || !!(eng?.running || eng?.engine?.running);
  }

  hasActiveUnfinishedTest() {
    try {
      const raw = localStorage.getItem('myenglishlib_active_test');
      if (!raw) return false;
      const saved = JSON.parse(raw);
      // Bản lưu định dạng cũ (engineState không có v:2) không dựng lại được: coi như không có,
      // để không mời "Tiếp Tục Bài Cũ" rồi báo hết hạn.
      if (!saved || !saved.type || saved.type === 'word-rain' || saved.type === 'match' || !saved.engineState || saved.engineState.v !== 2) {
        this.clearActiveTest();
        return false;
      }
      if (saved.timestamp && Date.now() - saved.timestamp > 24 * 60 * 60 * 1000) {
        this.clearActiveTest();
        return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  getActiveTestData() {
    try {
      const raw = localStorage.getItem('myenglishlib_active_test');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  showConfirmModal({ title, desc, confirmText, cancelText, onConfirm, onCancel }) {
    const modal = document.getElementById('testConfirmModal');
    const titleEl = document.getElementById('testConfirmTitle');
    const descEl = document.getElementById('testConfirmDesc');
    const confirmBtn = document.getElementById('btnConfirmNewTest');
    const cancelBtn = document.getElementById('btnConfirmKeepTest');

    if (!modal) {
      if (confirm(desc || 'Bạn có chắc chắn muốn hủy bài cũ để tạo bài mới không?')) {
        onConfirm?.();
      } else {
        onCancel?.();
      }
      return;
    }

    if (titleEl) titleEl.textContent = title || 'Hủy Bài Kiểm Tra Đang Làm?';
    if (descEl) descEl.textContent = desc || 'Bài cũ chưa xong. Tạo bài mới sẽ xóa tiến độ bài hiện tại.';
    if (confirmBtn && confirmText) confirmBtn.textContent = confirmText;
    if (cancelBtn && cancelText) cancelBtn.textContent = cancelText;

    const cleanup = () => {
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
      confirmBtn?.removeEventListener('click', handleConfirm);
      cancelBtn?.removeEventListener('click', handleCancel);
      modal.removeEventListener('click', handleBackdropClick);
      document.removeEventListener('keydown', handleKeyDown);
    };

    const handleConfirm = () => {
      cleanup();
      onConfirm?.();
    };

    const handleCancel = () => {
      cleanup();
      onCancel?.();
    };

    const handleBackdropClick = (e) => {
      if (e.target === modal) {
        handleCancel();
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleCancel();
      }
    };

    confirmBtn?.addEventListener('click', handleConfirm);
    cancelBtn?.addEventListener('click', handleCancel);
    modal.addEventListener('click', handleBackdropClick);
    document.addEventListener('keydown', handleKeyDown);

    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
  }

  getMatchingWords() {
    // Dạng bài (scramble cần câu ví dụ) → trạng thái học → chặng
    return selectWords(this.allWords, {
      type: this.currentType,
      status: this.currentStatus,
      stage: this.currentStage
    }, {
      filterByStatus: (list, status) => storage.filterWordsByStatus(list, status)
    });
  }

  updateLivePreview() {
    const cfg = this.submodesConfig[this.currentType] || this.submodesConfig.quiz;

    // Mưa Từ chơi theo lượt 2 phút nên không cần chọn số câu
    const countField = document.getElementById('setupTestCountField');
    const timedGame = this.currentType === 'word-rain' || this.currentType === 'match';
    if (countField) countField.hidden = timedGame;

    // Giải thích trạng thái học đang chọn ("Cần ôn", "Từ sai"… không tự nói nghĩa)
    // Nghĩa của "Cần ôn", "Từ sai"… hiện khi rê chuột lên nút
    document.querySelectorAll('#setupTestStatusGroup [data-status]').forEach(btn => {
      btn.title = statusHelp(btn.dataset.status);
    });

    // Báo trước lượt Mưa Từ một mình có lên bảng xếp hạng không (trước đây chỉ biết ở màn kết quả)
    const rankNote = document.getElementById('setupTestRankNote');
    if (rankNote) {
      const solo = this.currentType === 'word-rain' && this.currentSubmode === 'solo';
      const match = this.currentType === 'match';
      rankNote.hidden = !solo && !match;
      if (solo) {
        rankNote.textContent = isRankedWordRain(this.getSetup())
          ? 'Lượt này được tính xếp hạng.'
          : `Không tính xếp hạng. Muốn ghi điểm, chọn "Tất cả" và "Tất cả ${TOTAL_STAGES} chặng".`;
      } else if (match) {
        rankNote.textContent = isRankedMatch(this.getSetup())
          ? 'Lượt này được tính xếp hạng riêng cho chế độ này.'
          : `Không tính xếp hạng. Muốn ghi điểm, chọn "Tất cả" và "Tất cả ${TOTAL_STAGES} chặng".`;
      }
    }

    const btnText = document.getElementById('btnStartTestText');
    if (btnText) {
      btnText.textContent = this.currentType === 'word-rain' && this.currentSubmode === 'duel'
        ? 'Vào Phòng Chơi Chung'
        : cfg.btnText;
    }
  }

  /** Công tắc "Tự Chuyển Câu" cạnh nút Đổi Thiết Lập Bài: ẩn ở Mưa Từ. */
  setAutoAdvanceVisible(visible) {
    const slot = document.getElementById('autoAdvanceSlot');
    if (slot) slot.hidden = !visible;
  }

  /** Tạo engine cho dạng bài, hiện đúng khung chứa. Ba engine có cùng interface. */
  mountEngine(type) {
    const boxIds = { quiz: 'quizContainer', scramble: 'scrambleContainer', 'fill-blank': 'fillBlankContainer' };
    const engines = { quiz: QuizController, scramble: ScrambleEngine, 'fill-blank': FillBlankEngine };
    const kind = engines[type] ? type : 'quiz';

    for (const [t, id] of Object.entries(boxIds)) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.style.display = t === kind ? 'block' : 'none';
      el.innerHTML = '';
    }

    const topBar = document.querySelector('#testExerciseView .exercise-top-bar');
    if (topBar) topBar.style.display = '';
    this.setAutoAdvanceVisible(true);

    const Engine = engines[kind];
    this.currentEngine = new Engine(document.getElementById(boxIds[kind]), {
      onComplete: () => {
        this.clearActiveTest();
        this.updateHeaderStats();
        if (topBar) topBar.style.display = 'none';
      },
      onReconfigure: () => this.showSetupView(),
      onStateChange: (state) => {
        // Làm lại / ôn lại từ sai từ màn hình kết quả -> hiện lại thanh trên
        const finished = !!state?.session?.result;
        if (topBar) topBar.style.display = finished ? 'none' : '';
        this.saveActiveTest();
      }
    });
    return this.currentEngine;
  }

  saveActiveTest() {
    if (!this.currentEngine || typeof this.currentEngine.getState !== 'function') return;
    const engineState = this.currentEngine.getState();
    if (engineState?.session?.result) {
      this.clearActiveTest();
      return;
    }
    const scopeBadge = document.getElementById('exerciseTestScopeBadge');
    const data = {
      version: 1,
      timestamp: Date.now(),
      type: this.currentType,
      status: this.currentStatus,
      stage: this.currentStage,
      count: this.currentCount,
      submode: this.currentSubmode,
      scopeBadgeText: scopeBadge ? scopeBadge.textContent : '',
      engineState
    };
    try {
      const json = JSON.stringify(data);
      // Bài rất dài (vd. điền từ "Tất cả" ~475 KB) ghi lại sau mỗi câu sẽ chậm và có thể
      // đầy localStorage: không lưu để khôi phục, và xoá bản cũ để F5 không dựng lại bài lệch.
      if (json.length > MAX_ACTIVE_TEST_CHARS) {
        this.clearActiveTest();
        return;
      }
      localStorage.setItem('myenglishlib_active_test', json);
      document.documentElement.classList.add('has-active-test');
    } catch (e) {
      console.warn('Unable to save active test state to localStorage:', e);
      this.clearActiveTest(); // không để lại bản cũ không khớp trạng thái hiện tại
    }
  }

  clearActiveTest() {
    try {
      localStorage.removeItem('myenglishlib_active_test');
      document.documentElement.classList.remove('has-active-test');
    } catch (e) {}
  }

  tryRestoreActiveTest() {
    try {
      const raw = localStorage.getItem('myenglishlib_active_test');
      if (!raw) return false;
      const saved = JSON.parse(raw);
      if (!saved || !saved.type || !saved.engineState || saved.type === 'word-rain' || saved.type === 'match') {
        this.clearActiveTest();
        return false;
      }

      // Check expiry (24 hours)
      if (saved.timestamp && Date.now() - saved.timestamp > 24 * 60 * 60 * 1000) {
        this.clearActiveTest();
        return false;
      }

      // Clean up URL parameters if restoring existing test
      if (window.location.search) {
        try {
          window.history.replaceState({}, '', window.location.pathname);
        } catch (e) {}
      }

      this.currentType = saved.type;
      this.currentStatus = saved.status || 'all';
      this.currentStage = saved.stage;
      this.currentCount = saved.count;
      this.currentSubmode = saved.submode;

      // Synchronize setup UI inputs
      const stageSelect = document.getElementById('setupTestStage');
      if (stageSelect) stageSelect.value = this.currentStage;
      this.syncSetupButtons();
      this.renderStageOptions();
      this.renderSubmodes();

      const setupView = document.getElementById('testSetupView');
      const exerciseView = document.getElementById('testExerciseView');
      const scopeBadge = document.getElementById('exerciseTestScopeBadge');

      if (setupView) setupView.style.display = 'none';
      if (exerciseView) {
        exerciseView.style.display = 'block';
        exerciseView.dataset.testType = this.currentType;
      }
      if (scopeBadge && saved.scopeBadgeText) {
        scopeBadge.textContent = saved.scopeBadgeText;
      }

      const engine = this.mountEngine(this.currentType);
      const wordsById = new Map(this.allWords.map(w => [w.id, w]));
      if (!engine.restore(saved.engineState, { wordsById })) {
        throw new Error('Saved test state is missing or from an older version');
      }
      if (saved.engineState?.session?.result) {
        const topBar = document.querySelector('#testExerciseView .exercise-top-bar');
        if (topBar) topBar.style.display = 'none';
      }

      return true;
    } catch (err) {
      console.error('Error restoring active test:', err);
      this.clearActiveTest();
      this.showSetupView();
      showToast({
        message: 'Bài dở trước đó không khôi phục được nên đã làm mới.',
        type: 'warning',
        duration: 4000
      });
      return false;
    }
  }

  startTest() {
    if (!this.allWords || this.allWords.length === 0) {
      showNotificationModal({
        title: 'Không thể tải dữ liệu',
        message: 'Không tải được từ vựng. Kiểm tra mạng rồi thử lại.',
        type: 'error',
        confirmText: 'Tải lại trang',
        onConfirm: () => window.location.reload()
      });
      return;
    }

    const matchingWords = this.getMatchingWords();
    if (!matchingWords || matchingWords.length === 0) {
      if (this.currentStatus === 'due') {
        showNotificationModal({
          title: 'Không có từ nào cần ôn hôm nay!',
          message: 'Bạn đã ôn xong hôm nay. Hãy học từ mới hoặc ôn tự do nhé!',
          type: 'success',
          confirmText: 'Tuyệt vời'
        });
      } else if (this.currentStatus === 'learned') {
        showNotificationModal({
          title: 'Chưa có từ vựng đã học',
          message: 'Phạm vi này chưa có từ đã học. Hãy chọn "Tất cả".',
          type: 'warning',
          confirmText: 'Đã hiểu'
        });
      } else if (this.currentStatus === 'unlearned') {
        showNotificationModal({
          title: 'Đã hoàn thành chặng này!',
          message: 'Bạn đã gặp hết từ trong phạm vi này. Chọn "Đã học" hoặc "Tất cả" để ôn lại.',
          type: 'success',
          confirmText: 'Tuyệt vời'
        });
      } else if (this.currentStatus === 'mistakes') {
        showNotificationModal({
          title: 'Danh sách từ sai đang trống!',
          message: 'Không có từ sai nào trong phạm vi này.',
          type: 'success',
          confirmText: 'Đã hiểu'
        });
      } else {
        showNotificationModal({
          title: 'Không tìm thấy từ vựng',
          message: 'Không tìm thấy từ vựng nào trong chặng này. Vui lòng chọn lại chặng học!',
          type: 'warning',
          confirmText: 'Đã hiểu'
        });
      }
      return;
    }

    const setupView = document.getElementById('testSetupView');
    const exerciseView = document.getElementById('testExerciseView');
    const scopeBadge = document.getElementById('exerciseTestScopeBadge');
    const wordRainBox = document.getElementById('wordRainContainer');

    this.destroyEngine();
    this.syncUrlToSetup();
    if (setupView) setupView.style.display = 'none';
    if (exerciseView) {
      exerciseView.style.display = 'block';
      exerciseView.dataset.testType = this.currentType;
    }

    // mountEngine() lo 3 khung bài luyện; Mưa Từ có khung riêng
    for (const id of ['quizContainer', 'scrambleContainer', 'fillBlankContainer']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; el.innerHTML = ''; }
    }
    if (wordRainBox) { wordRainBox.style.display = 'none'; wordRainBox.innerHTML = ''; }
    const matchBox = document.getElementById('matchContainer');
    if (matchBox) { matchBox.style.display = 'none'; matchBox.innerHTML = ''; }

    // Nhãn phạm vi cho badge Mưa Từ (3 dạng còn lại dùng scopeBadgeText)
    const stageLabel = (this.currentStage === 'all' ? `Toàn bộ ${TOTAL_STAGES} chặng` : `Chặng ${this.currentStage}`)
      + statusSuffix(this.currentStatus);

    const countNum = resolveCount(
      this.isCheckpoint ? CHECKPOINT_QUESTION_COUNT : this.currentCount,
      matchingWords.length
    );

    if (this.currentType === 'match') {
      if (matchBox) matchBox.style.display = 'block';
      this.setAutoAdvanceVisible(false);             // game 60 giây: không có câu để tự chuyển
      if (scopeBadge) scopeBadge.textContent = `${stageLabel} • Ghép Cặp (${this.submodesConfig.match.modes.find(m => m.mode === this.currentSubmode)?.label || 'Chữ Anh ↔ Việt'}) • ${matchingWords.length} từ`;
      this.currentEngine = new MatchGameEngine(matchBox, {
        allWords: this.allWords,
        onComplete: () => this.updateHeaderStats(),
        signIn: () => authManager.signInWithGoogle()   // nút "Đăng Nhập" trên bảng xếp hạng (engine không import auth)
      });
      this.currentEngine.onReconfigure = () => this.showSetupView();
      // Chỉ lượt chơi đủ (mọi từ, mọi chặng) mới lên bảng xếp hạng của chế độ đang chọn
      const ranked = isRankedMatch(this.getSetup());
      this.currentEngine.start(matchingWords, { ranked, mode: normalizeMatchMode(this.currentSubmode) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return; // Game thời gian thực: không lưu để khôi phục
    }

    if (this.currentType === 'word-rain') {
      if (wordRainBox) wordRainBox.style.display = 'block';
      this.setAutoAdvanceVisible(false);             // Mưa Từ không có câu hỏi để tự chuyển
      if (scopeBadge) scopeBadge.textContent = `${stageLabel} • Mưa Từ • ${matchingWords.length} từ`;

      if (this.currentSubmode === 'duel') {
        if (scopeBadge) scopeBadge.textContent = `${stageLabel} • Mưa Từ • Chơi Chung 2 Người`;
        this.currentEngine = new DuelLobby(wordRainBox, {
          allWords: this.allWords,
          words: matchingWords,
          scopeLabel: stageLabel,
          onComplete: () => this.updateHeaderStats(),
          onReconfigure: () => this.showSetupView()
        });
        this.currentEngine.show();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      this.currentEngine = new WordRainEngine(wordRainBox, {
        allWords: this.allWords,
        onComplete: () => {
          this.updateHeaderStats();
        },
        signIn: () => authManager.signInWithGoogle()   // nút "Đăng Nhập" trên bảng xếp hạng (engine không import auth)
      });
      this.currentEngine.onReconfigure = () => {
        this.showSetupView();
      };
      // Chỉ lượt chơi toàn bộ từ vựng mới lên bảng xếp hạng (cùng độ khó cho mọi người)
      const ranked = isRankedWordRain(this.getSetup());
      this.currentEngine.start(matchingWords, { ranked });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return; // Game thời gian thực: không lưu để khôi phục
    }

    if (scopeBadge) {
      scopeBadge.textContent = scopeBadgeText(this.getSetup(), countNum);
    }

    const meta = this.isCheckpoint
      ? { isCheckpoint: true, stageId: parseInt(this.currentStage, 10) }
      : {};
    this.mountEngine(this.currentType).start({
      words: matchingWords,
      count: countNum,
      mode: this.currentSubmode,
      fallbackWords: this.allWords,
      meta
    });

    this.saveActiveTest();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /**
   * URL = bài đang chạy, không còn `autostart`: F5 ở màn kết quả không tự mở bài mới,
   * F5 giữa bài khớp đúng bài đã lưu, F5 giữa mini-game giữ dạng + chế độ đã chọn.
   */
  syncUrlToSetup() {
    try {
      const search = setupToSearch(this.getSetup());
      window.history.replaceState({}, '', window.location.pathname + (search ? `?${search}` : ''));
    } catch (e) {}
  }

  destroyEngine() {
    if (this.currentEngine && typeof this.currentEngine.destroy === 'function') {
      this.currentEngine.destroy();
    }
    this.currentEngine = null;
  }

  showSetupView() {
    this.clearActiveTest();
    this.destroyEngine();
    const setupView = document.getElementById('testSetupView');
    const exerciseView = document.getElementById('testExerciseView');
    const topBar = document.querySelector('#testExerciseView .exercise-top-bar');
    if (topBar) topBar.style.display = '';
    if (exerciseView) exerciseView.style.display = 'none';
    if (setupView) setupView.style.display = 'block';

    const quizBox = document.getElementById('quizContainer');
    const scrambleBox = document.getElementById('scrambleContainer');
    const fillBlankBox = document.getElementById('fillBlankContainer');
    if (quizBox) quizBox.innerHTML = '';
    if (scrambleBox) scrambleBox.innerHTML = '';
    if (fillBlankBox) fillBlankBox.innerHTML = '';
    const wordRainBox = document.getElementById('wordRainContainer');
    if (wordRainBox) { wordRainBox.style.display = 'none'; wordRainBox.innerHTML = ''; }
    const matchBox = document.getElementById('matchContainer');
    if (matchBox) { matchBox.style.display = 'none'; matchBox.innerHTML = ''; }

    this.updateLivePreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new TestPageApp();

  eventBus.on(EVENTS.AUTH_STATE_CHANGED, () => {
    app.updateHeaderStats();
    app.renderStageOptions();
    app.updateLivePreview();
  });
});
