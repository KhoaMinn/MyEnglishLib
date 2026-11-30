// ==========================================================================
// MYENGLISHLIB - DEBOUNCE UTILITY
// Delays function execution until after a pause in calls
// ==========================================================================

/**
 * Create a debounced version of a function.
 * The function will only execute after `delayMs` milliseconds
 * have passed since the last call.
 * @param {Function} fn - Function to debounce
 * @param {number} delayMs - Delay in milliseconds (default: 250)
 * @returns {Function} Debounced function
 */
export function debounce(fn, delayMs = 250) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delayMs);
  };
}
