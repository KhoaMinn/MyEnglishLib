// ==========================================================================
// MYENGLISHLIB - CENTRALIZED VOCABULARY DATA LOADER
// Singleton cached loader — fetch JSON once, reuse across all pages
// ==========================================================================

import { eventBus, EVENTS } from './event-bus.js';
import { storage } from '../core/storage.js';
import { A2_ADVANCE_FILE, A2_ADVANCE_OPENED_KEY, isA2AdvanceUnlocked } from '../core/progress/a2-advance.js';

let _cachedWords = null;
let _loadingPromise = null;
let _baseWords = null;
let _advWords = null;

async function fetchWords(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return data.words || [];
}

/** Máy này đã bấm Mở Quà (A2 Nâng Cao)? */
export function a2AdvanceOpenedHere() {
  try { return localStorage.getItem(A2_ADVANCE_OPENED_KEY) === '1'; } catch { return false; }
}

/** A2 Nâng Cao đã mở cho người học (js/core/progress/a2-advance.js)? */
export function isA2AdvanceOpen() {
  return isA2AdvanceUnlocked({ learnedIds: storage.getLearnedWords(), opened: a2AdvanceOpenedHere() });
}

/** Chỉ 880 từ A1/A2 (hộp quà, lượt có xếp hạng). */
export async function getBaseVocabularyWords() {
  if (!_baseWords) _baseWords = await fetchWords('./vocabulary_cambridge_a1_a2.json');
  return _baseWords;
}

/**
 * Bộ từ app dùng (singleton cache): 880 từ A1/A2, cộng A2 Nâng Cao khi đã mở quà.
 * Đây là chỗ duy nhất quyết định có từ A2 Nâng Cao hay không: mọi màn đọc từ đây.
 * Lỗi tải file A2 Nâng Cao → chỉ trả 880 từ, lần gọi sau tải lại.
 * @returns {Promise<Array>} Array of word objects
 */
export async function getVocabularyWords() {
  if (_cachedWords) return _cachedWords;

  // Prevent duplicate fetches if called concurrently
  if (_loadingPromise) return _loadingPromise;

  _loadingPromise = (async () => {
    try {
      const base = await getBaseVocabularyWords();
      if (!isA2AdvanceOpen()) {
        _cachedWords = base;
        return _cachedWords;
      }
      try {
        if (!_advWords) _advWords = await fetchWords(A2_ADVANCE_FILE);
        _cachedWords = [...base, ..._advWords];
        return _cachedWords;
      } catch (err) {
        console.error('[DataLoader] Failed to load A2 advance words:', err);
        return base;
      }
    } catch (err) {
      console.error('[DataLoader] Failed to load vocabulary data:', err);
      _cachedWords = null;
      eventBus.emit(EVENTS.DATA_LOAD_ERROR, { error: err.message });
      return [];
    } finally {
      _loadingPromise = null;
    }
  })();

  return _loadingPromise;
}

/** Bấm "Mở Quà": ghi dấu đã mở trên máy này, tải lại bộ từ (có A2 Nâng Cao). */
export async function openA2Advance() {
  try { localStorage.setItem(A2_ADVANCE_OPENED_KEY, '1'); } catch { /* chế độ riêng tư: chỉ mở trong lượt này */ }
  const base = await getBaseVocabularyWords();
  if (!_advWords) _advWords = await fetchWords(A2_ADVANCE_FILE);   // lỗi mạng: ném ra cho trang báo
  _cachedWords = [...base, ..._advWords];
  return _cachedWords;
}

/**
 * Clear cached data (useful for testing or forced reload).
 */
export function clearVocabularyCache() {
  _cachedWords = null;
  _loadingPromise = null;
  _baseWords = null;
  _advWords = null;
}
