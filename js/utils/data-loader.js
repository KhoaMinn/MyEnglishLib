// ==========================================================================
// MYENGLISHLIB - CENTRALIZED VOCABULARY DATA LOADER
// Singleton cached loader — fetch JSON once, reuse across all pages
// ==========================================================================

import { eventBus, EVENTS } from './event-bus.js';

let _cachedWords = null;
let _loadingPromise = null;

/**
 * Load vocabulary data with singleton caching.
 * The first call fetches from network; subsequent calls return cached data.
 * @returns {Promise<Array>} Array of word objects
 */
export async function getVocabularyWords() {
  if (_cachedWords) return _cachedWords;

  // Prevent duplicate fetches if called concurrently
  if (_loadingPromise) return _loadingPromise;

  _loadingPromise = (async () => {
    try {
      const response = await fetch('./vocabulary_cambridge_a1_a2.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      _cachedWords = data.words || [];
      return _cachedWords;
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

/**
 * Clear cached data (useful for testing or forced reload).
 */
export function clearVocabularyCache() {
  _cachedWords = null;
  _loadingPromise = null;
}
