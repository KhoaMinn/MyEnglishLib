// ==========================================================================
// MYENGLISHLIB - HTML SANITIZER
// Prevents XSS by escaping user/data content before innerHTML insertion
// ==========================================================================

/**
 * Escape HTML special characters to prevent XSS injection.
 * Use this for ALL dynamic data inserted via innerHTML/template literals.
 * @param {string} str - Raw string to escape
 * @returns {string} HTML-safe string
 */
export function escapeHtml(str) {
  if (str == null) return '';
  const s = String(str);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitize a URL to prevent javascript: protocol XSS.
 * Only allows http:, https:, and data: protocols.
 * @param {string} url - Raw URL string
 * @returns {string} Safe URL or empty string
 */
export function sanitizeUrl(url) {
  if (!url) return '';
  const s = String(url).trim();
  if (/^(https?:|data:image\/)/i.test(s)) {
    return s;
  }
  return '';
}
