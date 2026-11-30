// ==========================================================================
// MOCHI ENGLISH - ROADMAP PAGE CONTROLLER
// Manages index.html: Daily goals, 10-stage milestone trail (Clean SVG, No Emojis)
// ==========================================================================

import { visibleStages, stageOfWord, stageWordCounts, stageParam, baseWordsOnly } from '../core/practice/stages.js';
import { storage, updateHeaderStats, invalidateProgressCache } from '../core/storage.js';
import { getVocabularyWords, clearVocabularyCache, isA2AdvanceOpen, openA2Advance } from '../utils/data-loader.js';
import { renderErrorBoundary } from '../components/error-boundary.js';
import { ICONS } from '../utils/icons.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { CHECKPOINT_PASS_PERCENT, CHECKPOINT_QUESTION_COUNT, TOTAL_STAGES } from '../core/progress/policy.js';
import { DAILY_GOAL_OPTIONS, dailyGoalProgress } from '../core/progress/daily-goal.js';
import { giftProgress, isA2AdvanceId } from '../core/progress/a2-advance.js';

// Món Quà Bí Ẩn (mốc 880 từ): bấm "Mở Quà" là mở luôn chặng 11 A2 Nâng Cao (js/core/progress/a2-advance.js)
const GIFT_SVG = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5" rx="1"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>';

function percentOf(part, total) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

class RoadmapApp {
  constructor() {
    this.allWords = [];
    this.init();
  }

  async init() {
    this.updateHeaderStats();
    const loaded = await this.loadData();
    if (!loaded) return; // giữ thông báo lỗi, không vẽ đè lộ trình rỗng
    this.renderRoadmapStages();
    this.renderOverallSummary();
  }

  updateHeaderStats() {
    updateHeaderStats();
  }

  async loadData() {
    this.allWords = await getVocabularyWords();
    if (!this.allWords || this.allWords.length === 0) {
      const container = document.getElementById('roadmapTrailContainer');
      if (container) {
        renderErrorBoundary(container, {
          title: 'Không thể tải lộ trình bài học',
          message: 'Không tải được từ vựng. Kiểm tra mạng rồi thử lại.',
          onRetry: async () => {
            clearVocabularyCache();
            await this.init();
          }
        });
      }
      return false;
    }
    return true;
  }


  renderRoadmapStages() {
    const container = document.getElementById('roadmapTrailContainer');
    if (!container) return;

    const learnedList = storage.getLearnedWords();

    const howTo = document.getElementById('roadmapHowTo');
    if (howTo) {
      howTo.innerHTML = `Mỗi chặng: <strong>Học Thẻ</strong> → <strong>Checkpoint</strong> (${CHECKPOINT_QUESTION_COUNT} câu, đạt ${CHECKPOINT_PASS_PERCENT}%).`;
      howTo.hidden = false;
    }

    // Số từ thực tế mỗi chặng + số từ đã học mỗi chặng (theo wordRange của catalog)
    const stageTotals = stageWordCounts(this.allWords);
    const learnedPerStage = new Map();
    for (const id of learnedList) {
      const s = stageOfWord(id);
      if (s != null) learnedPerStage.set(s, (learnedPerStage.get(s) ?? 0) + 1);
    }

    const allStages = visibleStages(this.allWords);
    const title = document.getElementById('roadmapTitle');
    if (title) title.textContent = `Bản Đồ ${allStages.length} Chặng Chinh Phục Cambridge`;
    const isStageDone = (n) => (stageTotals.get(n) ?? 0) > 0 && (learnedPerStage.get(n) ?? 0) >= (stageTotals.get(n) ?? 0);
    // Không còn khóa chặng: đánh dấu chặng đầu tiên chưa học xong để người học biết nên đi tiếp từ đâu
    const nextStageNum = allStages.find((s) => !isStageDone(s.stage))?.stage ?? null;

    const stagesHtml = allStages.map((stg) => {
      const stageTotal = stageTotals.get(stg.stage) ?? 0;
      const stageLearned = learnedPerStage.get(stg.stage) ?? 0;
      const percent = percentOf(stageLearned, stageTotal);
      const isCompleted = isStageDone(stg.stage);
      const isNext = stg.stage === nextStageNum;

      const stageData = storage.getStageData(stg.stage);
      const hasPassedCheckpoint = stageData.completed && (stageData.bestScore >= CHECKPOINT_PASS_PERCENT);

      const checkIconSvg = `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;

      return `
        <div class="roadmap-stage-card ${isCompleted ? 'completed' : ''} ${isNext ? 'is-next' : ''}" id="stage-${stg.stage}">
          <div class="roadmap-stage-node">
            <div class="node-icon" style="color: ${isCompleted ? 'var(--accent-green)' : 'var(--primary-text)'};">
              ${isCompleted ? checkIconSvg : stg.iconSvg}
            </div>
            <div class="node-number">Chặng ${stg.stage}</div>
          </div>

          <div class="roadmap-stage-content">
            <div class="stage-header-row">
              <div class="stage-tags">
                <span class="stage-tag stage-num">Chặng ${stg.stage}</span>
                <span class="stage-tag ${stg.level.toLowerCase()}">${stg.tier}</span>
                <span class="stage-badge-name">${stg.badge}</span>
                ${isNext ? '<span class="stage-next-badge">Đang Học</span>' : ''}
              </div>
              ${isCompleted
                ? `<span class="stage-status is-done">${ICONS.check(15, 3)} Hoàn Thành</span>`
                : `<span class="stage-status">${stageLearned}/${stageTotal} từ</span>`}
            </div>

            <div class="progress-bar stage-progress">
              <div class="progress-bar-fill${isCompleted ? ' is-success' : ''}" style="width: ${percent}%;"></div>
            </div>

            <div class="stage-actions-row">
              <a href="flashcard.html?stage=${stageParam(stg.stage)}" class="btn-3d-primary">Học Thẻ</a>
              <a href="test.html?mode=checkpoint&stage=${stageParam(stg.stage)}&autostart=1" class="btn-3d-secondary" title="Bài ${CHECKPOINT_QUESTION_COUNT} câu trắc nghiệm: đạt ${CHECKPOINT_PASS_PERCENT}% để hoàn thành chặng">
                ${hasPassedCheckpoint ? `${ICONS.check(15, 3)} Checkpoint <span class="stage-ck-score">${stageData.bestScore}%</span>` : 'Checkpoint'}
              </a>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Món Quà Bí Ẩn (sau Chặng 10): mở xong thì hộp biến mất, chặng 11 A2 Nâng Cao hiện ở chỗ đó
    if (this.hasA2Advance()) {
      container.innerHTML = stagesHtml;
      return;
    }
    const gift = giftProgress(learnedList, baseWordsOnly(this.allWords));
    const grandTotal = gift.total;
    const learnedTotal = gift.learned;
    const isAllUnlocked = gift.ready;
    const mysteryPercent = gift.percent;
    const giftAction = isAllUnlocked
      ? '<button type="button" class="btn-3d-primary mystery-gift-btn" data-gift-open>Mở Quà</button>'
      : '';

    const mysteryGiftHtml = `
      <div class="roadmap-stage-card mystery-stage-card ${isAllUnlocked ? 'completed' : ''}" id="stage-mystery-gift">
        <div class="roadmap-stage-node mystery-stage-node">
          <div class="node-icon mystery-icon-box">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 12 20 22 4 22 4 12"></polyline>
              <rect x="2" y="7" width="20" height="5" rx="1"></rect>
              <line x1="12" y1="22" x2="12" y2="7"></line>
              <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path>
              <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path>
            </svg>
            <span class="mystery-q-badge">?</span>
          </div>
          <div class="node-number">Quà Tặng</div>
        </div>

        <div class="roadmap-stage-content">
          <div class="stage-header-row">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="stage-tag mystery">Kho Báu Cuối</span>
              <span class="stage-badge-name mystery">Món Quà Bí Ẩn</span>
            </div>
            <div class="mystery-status-text ${isAllUnlocked ? 'unlocked' : 'locked'}">
              ${isAllUnlocked ? '✓ ĐÃ MỞ KHÓA HOÀN TOÀN' : `MỞ KHÓA KHI ĐẠT ${grandTotal} TỪ`}
            </div>
          </div>

          <h3 class="stage-title">Món Quà Bí Ẩn</h3>
          <p class="stage-desc">
            ${isAllUnlocked ? `Bạn đã học hết ${grandTotal} từ A1/A2.` : `Học hết ${grandTotal} từ của ${TOTAL_STAGES} chặng để mở hộp quà.`}
          </p>

          <div class="stage-progress-text">
            <span>Tiến độ mở khóa:</span>
            <span style="color: ${isAllUnlocked ? 'var(--accent-green)' : 'var(--secondary-text)'}; font-weight: 700;">${learnedTotal}/${grandTotal} từ (${mysteryPercent}%)</span>
          </div>
          <div class="progress-bar is-md">
            <div class="progress-bar-fill is-mystery" style="width: ${mysteryPercent}%;"></div>
          </div>
          ${giftAction ? `<div class="stage-actions-row">${giftAction}</div>` : ''}
        </div>
      </div>
    `;

    container.innerHTML = stagesHtml + mysteryGiftHtml;
    this.bindGift(container);
  }

  /** Bộ từ đang dùng đã có A2 Nâng Cao (đã mở quà)? */
  hasA2Advance() {
    return this.allWords.some(w => isA2AdvanceId(w.id));
  }

  /** Sync xong mà tài khoản đã mở A2 Nâng Cao ở máy khác (đã học từ A2 Nâng Cao): tải lại bộ từ. */
  async refreshWordsIfUnlocked() {
    if (this.hasA2Advance() || !isA2AdvanceOpen()) return;
    clearVocabularyCache();
    this.allWords = await getVocabularyWords();
  }

  /** Nút "Mở Quà": gắn một lần lên khung lộ trình (nội dung vẽ lại nhiều lần). */
  bindGift(container) {
    if (container.dataset.giftBound) return;
    container.dataset.giftBound = '1';
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-gift-open]');
      if (btn && !btn.disabled) this.openGift(btn);
    });
  }

  /** Mở hộp: nhận luôn A2 Nâng Cao (không hỏi xác nhận), pháo giấy + lời chúc mừng, chặng 11 hiện ngay. */
  async openGift(btn) {
    btn.disabled = true;   // chạm đúp không mở hai lần
    const [{ showNotificationModal }, { celebrate }] = await Promise.all([
      import('../components/notification-modal.js'),
      import('../components/confetti.js')
    ]);
    try {
      this.allWords = await openA2Advance();
    } catch (err) {
      console.error('[Roadmap] Lỗi mở quà A2 Nâng Cao:', err);
      showNotificationModal({ title: 'Chưa Mở Được Quà', message: 'Không tải được từ A2 Nâng Cao. Kiểm tra mạng rồi thử lại.', type: 'error' });
      if (btn.isConnected) btn.disabled = false;
      return;
    }
    this.renderRoadmapStages();
    this.renderOverallSummary();
    celebrate();
    showNotificationModal({
      title: 'Chúc Mừng Bạn!',
      message: 'Bạn đã học tập rất chăm chỉ. Hãy tiếp tục học các từ vựng A2 Nâng Cao để giỏi hơn nhé!',
      type: 'success',
      iconHtml: GIFT_SVG,
      iconClass: 'is-gift',
      confirmText: 'Tiếp Tục Học'
    });
  }

  /** Mục tiêu hôm nay: vòng tiến độ (từ đã luyện trong ngày / mục tiêu) và chọn mục tiêu (ẩn sẵn). */
  dailyGoalView() {
    const p = dailyGoalProgress(storage.getTodayLearnedCount(), storage.getDailyGoal());
    return {
      p,
      title: p.done ? 'Đạt mục tiêu hôm nay!' : 'Mục tiêu hôm nay',
      sub: p.done ? 'Học thêm vẫn được tính' : `Còn ${p.left} từ nữa`,
      ringLabel: `Đã luyện ${p.count} trên ${p.goal} từ hôm nay`
    };
  }

  dailyGoalHtml() {
    const { p, title, sub, ringLabel } = this.dailyGoalView();
    const chips = DAILY_GOAL_OPTIONS.map(n =>
      `<button type="button" class="chip-btn${n === p.goal ? ' active' : ''}" data-goal="${n}" aria-pressed="${n === p.goal}">${n} từ</button>`
    ).join('');
    return `
        <div class="daily-goal${p.done ? ' is-done' : ''}" style="--goal-ratio: ${p.ratio}">
          <div class="daily-goal-row">
            <div class="daily-goal-ring" role="img" aria-label="${ringLabel}">
              <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="daily-goal-track" cx="60" cy="60" r="50"></circle><circle class="daily-goal-value" cx="60" cy="60" r="50"></circle></svg>
              <div class="daily-goal-num"><strong>${p.count}</strong><small>/ ${p.goal} từ</small></div>
            </div>
            <div class="daily-goal-text"><strong>${title}</strong><span>${sub}</span></div>
          </div>
          <button type="button" class="daily-goal-edit" data-goal-edit aria-expanded="false">Đổi Mục Tiêu</button>
          <div class="daily-goal-picker" data-goal-picker hidden>
            <p class="daily-goal-picker-title">Mỗi ngày bạn muốn luyện bao nhiêu từ?</p>
            <div class="chip-selector">${chips}</div>
          </div>
        </div>`;
  }

  /** "Đổi Mục Tiêu" và chọn mục tiêu: gắn một lần lên khung tổng quan (nội dung vẽ lại nhiều lần). */
  bindDailyGoal(container) {
    if (container.dataset.goalBound) return;
    container.dataset.goalBound = '1';
    container.addEventListener('click', (e) => {
      const edit = e.target.closest('[data-goal-edit]');
      if (edit) {
        const picker = container.querySelector('[data-goal-picker]');
        if (!picker) return;
        picker.hidden = !picker.hidden;
        edit.setAttribute('aria-expanded', String(!picker.hidden));
        return;
      }
      const chip = e.target.closest('[data-goal]');
      if (chip) {
        storage.setDailyGoal(Number(chip.dataset.goal));
        this.updateDailyGoal(container);
      }
    });
  }

  /** Đổi mục tiêu: sửa vòng và chữ tại chỗ (không vẽ lại khung): vòng không chạy lại từ 0, ô chọn vẫn mở. */
  updateDailyGoal(container) {
    const box = container.querySelector('.daily-goal');
    if (!box) { this.renderOverallSummary(); return; }
    const { p, title, sub, ringLabel } = this.dailyGoalView();
    box.classList.toggle('is-done', p.done);
    box.style.setProperty('--goal-ratio', String(p.ratio));
    box.querySelector('.daily-goal-ring')?.setAttribute('aria-label', ringLabel);
    const num = box.querySelector('.daily-goal-num');
    if (num) num.innerHTML = `<strong>${p.count}</strong><small>/ ${p.goal} từ</small>`;
    const text = box.querySelector('.daily-goal-text');
    if (text) text.innerHTML = `<strong>${title}</strong><span>${sub}</span>`;
    box.querySelectorAll('[data-goal]').forEach((chip) => {
      const on = Number(chip.dataset.goal) === p.goal;
      chip.classList.toggle('active', on);
      chip.setAttribute('aria-pressed', String(on));
    });
  }

  renderOverallSummary() {
    const summaryContainer = document.getElementById('overallSummaryCard');
    if (!summaryContainer) return;
    this.bindDailyGoal(summaryContainer);

    const learnedTotal = storage.getLearnedWords().length;
    const grandTotal = this.allWords.length;
    const overallPercent = percentOf(learnedTotal, grandTotal);
    const dueCount = storage.getDueReviewCount();

    const srsBannerHtml = dueCount > 0 ? `
      <div class="srs-today-banner">
        <div>
          <h4 class="srs-today-title">Ôn Tập Hôm Nay</h4>
          <p class="srs-today-desc">Bạn có <strong>${dueCount} từ</strong> đến hạn ôn lại.</p>
        </div>
        <div class="srs-today-actions">
          <a href="test.html?status=due&stage=all" class="btn-3d-primary" style="padding: 10px 20px; font-size: 14.5px;">
            Kiểm Tra (${dueCount})
          </a>
          <a href="flashcard.html?mode=srs" class="btn-3d-secondary" style="padding: 10px 18px; font-size: 14.5px;">
            Học Thẻ
          </a>
        </div>
      </div>
    ` : '';

    summaryContainer.innerHTML = `
      ${srsBannerHtml}
      <div class="overall-summary-card">
        <h3 class="overall-summary-title">
          Tổng Quan Tiến Trình Chinh Phục
        </h3>
        <p class="overall-summary-desc">
          Bạn đã học <strong>${learnedTotal}</strong> / <strong>${grandTotal}</strong> từ vựng Cambridge
        </p>
        <div class="overall-summary-progress-wrap">
          <div class="progress-bar is-lg">
            <div class="progress-bar-fill is-success" style="width: ${overallPercent}%;"></div>
          </div>
          <span class="overall-summary-percent">${overallPercent}%</span>
        </div>
        ${this.dailyGoalHtml()}
        <p class="help-note overall-summary-note">
          ${learnedTotal === 0
            ? 'Mới bắt đầu? Bấm <strong>Học Thẻ</strong> ở Chặng 1.'
            : '<strong>Đã học</strong> = đã mở thẻ hoặc trả lời từ đó.'}
        </p>
      </div>
    `;
  }
}

function bootRoadmapPage() {
  const app = new RoadmapApp();

  // Re-render sau khi auth + cloud sync xong
  eventBus.on(EVENTS.AUTH_STATE_CHANGED, async () => {
    await app.refreshWordsIfUnlocked();
    app.renderRoadmapStages();
    app.renderOverallSummary();
    app.updateHeaderStats();
  });

  eventBus.on(EVENTS.STAGES_UPDATED, () => {
    app.renderRoadmapStages();
    app.renderOverallSummary();
  });

  eventBus.on(EVENTS.CHECKPOINT_FINISHED, () => {
    app.renderRoadmapStages();
    app.renderOverallSummary();
  });

  // Quay lại bằng nút Back (bfcache): trang được khôi phục nguyên trạng cũ, kể cả cache tiến độ
  // trong bộ nhớ, trong khi trang khác (Thẻ Nhớ, Kiểm Tra) vừa ghi localStorage → đọc lại và vẽ lại.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || app.allWords.length === 0) return;
    invalidateProgressCache();
    app.renderRoadmapStages();
    app.renderOverallSummary();
    app.updateHeaderStats();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootRoadmapPage);
} else {
  bootRoadmapPage();
}
