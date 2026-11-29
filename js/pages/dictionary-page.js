// ==========================================================================
// MOCHI ENGLISH - DICTIONARY PAGE CONTROLLER
// Manages dictionary.html: Search, multi-filters (Level, Stage, Topic, POS), Cards
// ==========================================================================

import { audioPlayer } from '../shared/audio.js';
import { storage, updateHeaderStats } from '../core/storage.js';
import { getStages, wordsInStage, stageWordCounts } from '../core/practice/stages.js';
import { parseStage } from '../core/practice/setup.js';
import { TOTAL_STAGES } from '../core/progress/policy.js';
import { escapeHtml } from '../utils/sanitize.js';
import { getVocabularyWords, clearVocabularyCache } from '../utils/data-loader.js';
import { debounce } from '../utils/debounce.js';
import { searchWords } from '../core/word-search.js';
import { heartBurst } from '../components/particles.js';
import { eventBus, EVENTS } from '../utils/event-bus.js';

/** Số thẻ thêm vào lưới mỗi khung hình khi "Hiện nốt" (giữ mỗi khung dưới ~20ms). */
const RENDER_CHUNK = 24;

class DictionaryPageApp {
  constructor() {
    this.allWords = [];
    this.filteredWords = [];
    this.currentStatus = 'all';
    this.currentStage = 'all';
    this.searchQuery = '';
    this.pageSize = 24;
    this.shownCount = 0;      // số thẻ đang có trong lưới
    this.renderToken = 0;     // tăng mỗi lần vẽ lại → lượt vẽ dần cũ tự dừng

    this.init();
  }

  async init() {
    this.updateHeaderStats();
    this.checkUrlParams();
    await this.loadData();
    this.populateFilters();
    this.applyFilters();
    this.bindDOMEvents();
  }

  updateHeaderStats() {
    updateHeaderStats();
  }

  checkUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const stageParam = params.get('stage');
    if (stageParam) {
      // Chặng không hợp lệ → 'all' (khớp với bộ lọc thực tế được áp dụng)
      this.currentStage = String(parseStage(stageParam));
    }
  }

  async loadData() {
    this.allWords = (await getVocabularyWords()) || [];
  }

  /** Không tải được từ điển: báo lỗi + Thử Lại (cùng mẫu .empty-state với Sổ từ sai), không báo "không tìm thấy". */
  renderLoadError(grid) {
    const countBadge = document.getElementById('resultCountBadge');
    if (countBadge) countBadge.textContent = '–';
    const loadMoreBtn = document.getElementById('btnLoadMore');
    if (loadMoreBtn) loadMoreBtn.style.display = 'none';

    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon is-error" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
        </div>
        <h3 class="empty-state-title">Không Tải Được Dữ Liệu Từ Vựng</h3>
        <p class="empty-state-text">Kiểm tra mạng rồi thử lại.</p>
        <div class="empty-state-actions">
          <button type="button" class="btn-3d-primary" id="btnRetryDictionary">Thử Lại</button>
        </div>
      </div>
    `;
    grid.querySelector('#btnRetryDictionary')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      clearVocabularyCache();
      await this.loadData();
      this.populateFilters();
      this.applyFilters();
    });
  }

  populateFilters() {
    // Stage dropdown (chưa tải được từ điển thì giữ nhãn sẵn có, không ghi "0 từ vựng")
    const stageSelect = document.getElementById('filterStage');
    if (stageSelect && this.allWords.length > 0) {
      const counts = stageWordCounts(this.allWords);
      stageSelect.innerHTML = `<option value="all">Tất cả ${TOTAL_STAGES} chặng (${this.allWords.length} từ vựng)</option>`
        + getStages().map(stg =>
          `<option value="${stg.stage}">Chặng ${stg.stage}: ${escapeHtml(stg.badge)} (${counts.get(stg.stage) ?? 0} từ)</option>`
        ).join('');
      if (this.currentStage !== 'all') {
        stageSelect.value = this.currentStage;
      }
    }

    // Status buttons active state
    document.querySelectorAll('.status-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.status === this.currentStatus);
    });
  }

  applyFilters() {
    // 1. Status filter (Tất cả, Đã học, Chưa học)
    const byStatus = storage.filterWordsByStatus(this.allWords, this.currentStatus);

    // 2. Stage filter (chọn chặng) — 'all' hoặc giá trị không hợp lệ → giữ nguyên danh sách
    const byStage = wordsInStage(byStatus, this.currentStage);

    // 3. Tìm kiếm: không phân biệt dấu, xếp theo độ khớp (js/core/word-search.js)
    this.filteredWords = searchWords(byStage, this.searchQuery);

    this.render();
  }

  /** HTML một thẻ từ trong lưới. */
  cardHtml(w) {
    const isFav = storage.isFavorite(w.id);
    const isLearned = storage.isWordLearned(w.id);

    return `
        <div class="vocab-card ${isLearned ? 'learned' : ''}" data-id="${w.id}">
          <div>
            <div class="card-header-row">
              <div class="card-badges">
                <span class="badge-level ${escapeHtml(w.level).toLowerCase()}">${escapeHtml(w.cambridge_tier)}</span>
                <span class="badge-pos">${escapeHtml(w.part_of_speech.vi)}</span>
              </div>
              <div class="card-actions">
                <button class="icon-btn btn-speak" data-word="${escapeHtml(w.word)}" title="Nghe phát âm">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
                </button>
                <button class="icon-btn favorite ${isLearned ? 'learned' : ''} ${!isLearned && isFav ? 'active' : ''}" data-id="${w.id}" title="${isLearned ? 'Đã học từ này (dấu tích xanh)' :(isFav ? 'Bỏ lưu yêu thích' : 'Lưu từ yêu thích')}" ${isLearned ? 'disabled aria-disabled="true"' : ''}>
                  ${isLearned
                    ? `<svg class="check-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`
                    : `<svg class="heart-icon" width="17" height="17" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>`
                  }
                </button>
              </div>
            </div>

            <div class="vocab-word-title">${escapeHtml(w.word)}</div>
            <div class="vocab-vi-meaning">${escapeHtml(w.meaning_vi)}</div>
            <div class="vocab-en-def">${escapeHtml(w.meaning_en)}</div>
          </div>

          <div>
            <div class="vocab-example-box">
              <div class="example-en">“${escapeHtml(w.example_en)}”</div>
              <div class="example-vi"><strong style="color: var(--secondary-blue);">Dịch:</strong> ${escapeHtml(w.example_vi)}</div>
            </div>
            <div class="card-topic-tag">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align: -1px; margin-right: 4px;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${escapeHtml(w.topic)}
            </div>
          </div>
        </div>
      `;
  }

  render() {
    const grid = document.getElementById('vocabGrid');
    if (!grid) return;
    this.renderToken++;              // huỷ lượt "Hiện nốt" đang vẽ dần (bộ lọc vừa đổi)
    if (this.allWords.length === 0) {
      this.renderLoadError(grid);
      return;
    }

    const countBadge = document.getElementById('resultCountBadge');
    if (countBadge) {
      countBadge.textContent = `${this.filteredWords.length} từ vựng`;
    }

    const total = this.filteredWords.length;
    this.shownCount = Math.min(this.pageSize, total);

    if (total === 0) {
      grid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 60px 20px;">
          <div style="margin-bottom: 16px; color: var(--secondary-blue); display: flex; justify-content: center;">
            <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          </div>
          <h3 style="color: var(--secondary-blue); font-size: 20px;">Không tìm thấy từ vựng phù hợp</h3>
          <p style="color: var(--text-muted); margin-top: 8px;">Thử từ khóa hoặc bộ lọc khác.</p>
        </div>
      `;
      this.updateLoadMore();
      return;
    }

    grid.innerHTML = this.filteredWords.slice(0, this.shownCount).map(w => this.cardHtml(w)).join('');
    this.updateLoadMore();
  }

  updateLoadMore() {
    const loadMoreBtn = document.getElementById('btnLoadMore');
    if (!loadMoreBtn) return;
    const remaining = this.filteredWords.length - this.shownCount;
    loadMoreBtn.style.display = remaining > 0 ? 'inline-flex' : 'none';
    // Nút hiện toàn bộ phần còn lại (không phải thêm từng trang), nên nói rõ số từ
    const label = loadMoreBtn.querySelector('.load-more-label');
    if (label) label.textContent = `Hiện Nốt ${remaining} Từ Còn Lại`;
  }

  /**
   * "Hiện Nốt N Từ Còn Lại": thêm dần RENDER_CHUNK thẻ mỗi khung hình thay vì vẽ cả
   * 880 thẻ một lúc (từng khoá trang ~700ms). Đổi bộ lọc giữa chừng thì lượt này dừng.
   */
  showRemaining() {
    const grid = document.getElementById('vocabGrid');
    if (!grid) return;
    const token = ++this.renderToken;
    const words = this.filteredWords;
    const loadMoreBtn = document.getElementById('btnLoadMore');
    if (loadMoreBtn) loadMoreBtn.style.display = 'none';

    const step = () => {
      if (token !== this.renderToken) return;
      const end = Math.min(this.shownCount + RENDER_CHUNK, words.length);
      grid.insertAdjacentHTML('beforeend', words.slice(this.shownCount, end).map(w => this.cardHtml(w)).join(''));
      this.shownCount = end;
      if (end < words.length) requestAnimationFrame(step);
    };
    step();
  }

  toggleFavorite(btn) {
    const card = btn.closest('.vocab-card');
    if ((card && card.classList.contains('learned')) || btn.disabled) {
      return; // Đã được tích xanh thì khóa, không cho click
    }
    const id = parseInt(btn.dataset.id, 10);
    const active = storage.toggleFavorite(id);
    btn.classList.toggle('active', active);
    btn.title = active ? 'Bỏ lưu yêu thích' : 'Lưu từ yêu thích';
    const svg = btn.querySelector('svg');
    if (svg) svg.setAttribute('fill', active ? 'currentColor' : 'none');
    if (active) {
      btn.classList.remove('is-popping');
      void btn.offsetWidth;                 // chạy lại hoạt ảnh nảy mỗi lần thả tim
      btn.classList.add('is-popping');
      heartBurst(btn);
    }
  }

  bindDOMEvents() {
    const searchInput = document.getElementById('searchInput');
    const searchClearBtn = document.getElementById('searchClearBtn');
    if (searchInput) {
      const debouncedFilter = debounce((value) => {
        this.searchQuery = value;
        this.applyFilters();
      }, 250);
      searchInput.addEventListener('input', (e) => {
        if (searchClearBtn) {
          searchClearBtn.style.display = e.target.value.trim().length > 0 ? 'inline-flex' : 'none';
        }
        debouncedFilter(e.target.value);
      });

      if (searchClearBtn) {
        searchClearBtn.addEventListener('click', () => {
          searchInput.value = '';
          searchClearBtn.style.display = 'none';
          this.searchQuery = '';
          this.applyFilters();
          searchInput.focus();
        });
      }
    }

    // 1. Status selector buttons (Tất cả, Đã học, Chưa học)
    document.querySelectorAll('.status-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.status-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentStatus = btn.dataset.status;
        this.applyFilters();
      });
    });

    // 2. Stage dropdown
    document.getElementById('filterStage')?.addEventListener('change', (e) => {
      this.currentStage = e.target.value;
      this.applyFilters();
    });

    // 3. Load all remaining words (vẽ dần, xem showRemaining)
    document.getElementById('btnLoadMore')?.addEventListener('click', () => this.showRemaining());

    // 4. Loa + tim trên thẻ: một listener cho cả lưới (thẻ được thêm dần)
    document.getElementById('vocabGrid')?.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const speakBtn = target?.closest('.btn-speak');
      if (speakBtn) {
        audioPlayer.speak(speakBtn.dataset.word);
        return;
      }
      const favBtn = target?.closest('.icon-btn.favorite');
      if (favBtn) this.toggleFavorite(favBtn);
    });
  }
}

function bootDictionaryPage() {
  const app = new DictionaryPageApp();

  // Re-render sau khi auth + cloud sync xong
  eventBus.on(EVENTS.AUTH_STATE_CHANGED, () => {
    app.updateHeaderStats();
    app.applyFilters();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootDictionaryPage);
} else {
  bootDictionaryPage();
}
