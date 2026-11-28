// ==========================================================================
// MYENGLISHLIB - FISHER-YATES SHUFFLE
// Unbiased array shuffling (replaces broken sort(() => 0.5 - Math.random()))
// ==========================================================================

/**
 * Fisher-Yates (Knuth) shuffle — produces a uniformly random permutation.
 * Returns a NEW shuffled array (does not mutate original).
 * @param {Array} arr - Input array
 * @returns {Array} New shuffled array
 */
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
