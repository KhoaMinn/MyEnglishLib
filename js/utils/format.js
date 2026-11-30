// ==========================================================================
// MYENGLISHLIB - SHARED FORMATTING UTILITIES
// Centralized formatting functions used across multiple modules
// ==========================================================================

/**
 * Format study time in seconds to human-readable Vietnamese string.
 * Used by storage.js and leaderboard.js (was duplicated).
 * @param {number} totalSeconds - Total seconds
 * @returns {string} Formatted time string
 */
export function formatStudyTime(totalSeconds) {
  const sec = totalSeconds || 0;
  if (sec < 60) return `${sec} giây`;
  const minutes = Math.floor(sec / 60);
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const remainMins = minutes % 60;
  return remainMins > 0 ? `${hours} giờ ${remainMins} phút` : `${hours} giờ`;
}
