// ==========================================================================
// MOCHI ENGLISH - ROADMAP PAGE CONTROLLER
// Manages index.html: Daily goals, 10-stage milestone trail (Clean SVG, No Emojis)
// ==========================================================================

import { getStages, stageOfWord, stageWordCounts } from '../core/practice/stages.js';
import { storage, updateHeaderStats } from '../core/storage.js';
import { getVocabularyWords, clearVocabularyCache } from '../utils/data-loader.js';
import { renderErrorBoundary } from '../components/error-boundary.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';
import { CHECKPOINT_PASS_PERCENT, TOTAL_STAGES } from '../core/progress/policy.js';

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
          message: 'Không thể tải dữ liệu từ điển từ máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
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

    // Số từ thực tế mỗi chặng + số từ đã học mỗi chặng (theo wordRange của catalog)
    const stageTotals = stageWordCounts(this.allWords);
    const learnedPerStage = new Map();
    for (const id of learnedList) {
      const s = stageOfWord(id);
      if (s != null) learnedPerStage.set(s, (learnedPerStage.get(s) ?? 0) + 1);
    }

    const stagesHtml = getStages().map((stg) => {
      const stageTotal = stageTotals.get(stg.stage) ?? 0;
      const stageLearned = learnedPerStage.get(stg.stage) ?? 0;
      const percent = percentOf(stageLearned, stageTotal);
      const isCompleted = stageTotal > 0 && stageLearned >= stageTotal;

      const isUnlocked = storage.isStageUnlocked(stg.stage);
      const stageData = storage.getStageData(stg.stage);
      const hasPassedCheckpoint = stageData.completed && (stageData.bestScore >= CHECKPOINT_PASS_PERCENT);

      const checkIconSvg = `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
      const lockIconSvg = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>`;

      return `
        <div class="roadmap-stage-card ${isCompleted ? 'completed' : ''} ${!isUnlocked ? 'locked' : ''}" id="stage-${stg.stage}">
          <div class="roadmap-stage-node">
            <div class="node-icon" style="color: ${!isUnlocked ? 'var(--text-muted)' : (isCompleted ? 'var(--accent-green)' : 'var(--primary-blue)')};">
              ${!isUnlocked ? lockIconSvg : (isCompleted ? checkIconSvg : stg.iconSvg)}
            </div>
            <div class="node-number">Chặng ${stg.stage}</div>
          </div>

          <div class="roadmap-stage-content">
            <div class="stage-header-row">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span class="stage-tag ${stg.level.toLowerCase()}">${stg.tier}</span>
                <span class="stage-badge-name">${stg.badge}</span>
                ${hasPassedCheckpoint ? `
                  <span class="checkpoint-badge-pass">
                    Checkpoint ${stageData.bestScore}%
                  </span>
                ` : ''}
                ${!isUnlocked ? `
                  <span class="stage-locked-badge">
                    Khóa (Checkpoint Chặng ${stg.stage - 1} &ge; ${CHECKPOINT_PASS_PERCENT}%)
                  </span>
                ` : ''}
              </div>
              <div style="font-size: 13px; font-weight: 700; color: ${isCompleted ? 'var(--accent-green)' : 'var(--secondary-blue)'};">
                ${isCompleted ? 'ĐÃ HOÀN THÀNH' : `${stageLearned}/${stageTotal} từ`}
              </div>
            </div>

            <h3 class="stage-title">${stg.title}</h3>
            <p class="stage-desc">${stg.desc}</p>

            <div class="stage-progress-text">
              <span>Tiến độ chặng:</span>
              <span>${percent}%</span>
            </div>
            <div class="stage-progress-bar-wrap">
              <div class="stage-progress-bar-fill" style="width: ${percent}%;"></div>
            </div>

            <div class="stage-actions-row">
              <a href="${isUnlocked ? `flashcard.html?stage=${stg.stage}` : '#'}" class="btn-3d-primary" style="font-size: 14.5px; padding: 10px 22px;">
                Học Thẻ
              </a>

              <a href="${isUnlocked ? `test.html?stage=${stg.stage}` : '#'}" class="btn-3d-secondary" style="font-size: 14.5px; padding: 10px 20px;">
                Luyện Tập
              </a>

              <a href="${isUnlocked ? `test.html?mode=checkpoint&stage=${stg.stage}&autostart=1` : '#'}" class="btn-3d-checkpoint" style="font-size: 14px; padding: 10px 18px;" title="Vượt qua Checkpoint để mở khóa chặng kế (ngưỡng ${CHECKPOINT_PASS_PERCENT}%)">
                ${hasPassedCheckpoint ? 'Làm Lại Checkpoint' : 'Checkpoint'}
              </a>

              <a href="${isUnlocked ? `dictionary.html?stage=${stg.stage}` : '#'}" class="btn-3d-secondary" style="font-size: 14.5px; padding: 10px 18px; color: var(--text-muted);">
                Từ Điển
              </a>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Mystery Gift Milestone Card (Sau Chặng 10)
    const grandTotal = this.allWords.length;
    const learnedTotal = learnedList.length;
    const isAllUnlocked = grandTotal > 0 && learnedTotal >= grandTotal;
    const mysteryPercent = Math.min(100, percentOf(learnedTotal, grandTotal));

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

          <h3 class="stage-title">Món Quà Bí Ẩn: Kho Báu Tri Thức Cambridge</h3>
          <p class="stage-desc">
            Phần thưởng danh dự đặc biệt dành riêng cho người học kiên trì hoàn thành xuất sắc tất cả ${TOTAL_STAGES} chặng đường. Hãy chinh phục toàn bộ ${grandTotal} từ vựng để mở chiếc hộp bí mật này!
          </p>

          <div class="stage-progress-text">
            <span>Điều kiện mở khóa (Hoàn thành ${TOTAL_STAGES} chặng):</span>
            <span style="color: ${isAllUnlocked ? 'var(--accent-green)' : 'var(--secondary-blue)'}; font-weight: 700;">${learnedTotal}/${grandTotal} từ (${mysteryPercent}%)</span>
          </div>
          <div class="stage-progress-bar-wrap" style="margin-bottom: 0;">
            <div class="stage-progress-bar-fill mystery-progress-bar-fill" style="width: ${mysteryPercent}%;"></div>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = stagesHtml + mysteryGiftHtml;
  }

  renderOverallSummary() {
    const summaryContainer = document.getElementById('overallSummaryCard');
    if (!summaryContainer) return;

    const learnedTotal = storage.getLearnedWords().length;
    const grandTotal = this.allWords.length;
    const overallPercent = percentOf(learnedTotal, grandTotal);
    const dueCount = storage.getDueReviewCount();

    const srsBannerHtml = dueCount > 0 ? `
      <div class="srs-today-banner">
        <div>
          <h4 class="srs-today-title">Nhiệm Vụ Hôm Nay: Ôn Tập Ngắt Quãng (SRS)</h4>
          <p class="srs-today-desc">Bạn có <strong>${dueCount} từ vựng</strong> đến hạn cần ôn tập để củng cố trí nhớ.</p>
        </div>
        <div class="srs-today-actions">
          <a href="test.html?mode=srs&autostart=1" class="btn-3d-primary" style="padding: 10px 20px; font-size: 14.5px;">
            Kiểm Tra (${dueCount})
          </a>
          <a href="flashcard.html?mode=srs" class="btn-3d-secondary" style="padding: 10px 18px; font-size: 14.5px;">
            Học Thẻ
          </a>
        </div>
      </div>
    ` : '';

    const isAllUnlocked = storage.isAllStagesUnlocked();

    const controlsBarHtml = `
      <div class="roadmap-controls-bar">
        <button type="button" class="unlock-toggle-btn" id="btnToggleUnlockAll" title="Chuyển đổi chế độ khóa chặng">
          ${isAllUnlocked ? 'Khóa chặng theo Checkpoint' : 'Mở tự do tất cả chặng'}
        </button>
      </div>
    `;

    summaryContainer.innerHTML = `
      ${srsBannerHtml}
      <div class="overall-summary-card">
        <h3 class="overall-summary-title">
          Tổng Quan Tiến Trình Chinh Phục
        </h3>
        <p class="overall-summary-desc">
          Bạn đã làm chủ <strong>${learnedTotal}</strong> / <strong>${grandTotal}</strong> từ vựng Cambridge
        </p>
        <div class="overall-summary-progress-wrap">
          <div class="overall-summary-progress-track">
            <div class="overall-summary-progress-fill" style="width: ${overallPercent}%;"></div>
          </div>
          <span class="overall-summary-percent">${overallPercent}%</span>
        </div>
      </div>
      ${controlsBarHtml}
    `;

    document.getElementById('btnToggleUnlockAll')?.addEventListener('click', () => {
      storage.toggleUnlockAllStages();
      this.renderRoadmapStages();
      this.renderOverallSummary();
    });
  }
}

function bootRoadmapPage() {
  const app = new RoadmapApp();

  // Re-render sau khi auth + cloud sync xong
  eventBus.on(EVENTS.AUTH_STATE_CHANGED, () => {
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
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootRoadmapPage);
} else {
  bootRoadmapPage();
}
