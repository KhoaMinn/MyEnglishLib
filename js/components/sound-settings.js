// ==========================================================================
// MYENGLISHLIB - MỤC "ÂM THANH" TRONG MENU TÀI KHOẢN
// Hai công tắc (cả khi chưa đăng nhập): Âm Hiệu Ứng (sfx) và Giọng Đọc (tự đọc).
// Nạp ở cuối partials/header.html; điền vào chỗ trống <div class="auth-sound-section">.
// Trạng thái ở js/core/sound-prefs.js (localStorage, đổi ở tab khác cũng cập nhật).
// ==========================================================================

import { soundPrefs, SOUND_PREFS_KEY, LEGACY_WORDRAIN_SOUND_KEY } from '../core/sound-prefs.js';
import { sfx } from '../shared/sfx.js';
import { audioPlayer } from '../shared/audio.js';
import { ICONS } from '../utils/icons.js';

const ROWS = [
  { name: 'effects', label: 'Âm Hiệu Ứng', icon: () => ICONS.music(16) },
  { name: 'voice', label: 'Giọng Đọc', icon: () => ICONS.speakerLoud(16) }
];

function sectionHtml() {
  const prefs = soundPrefs.get();
  return `
      <div class="auth-theme-header">${ICONS.speakerSmall(14)}<span>Âm Thanh</span></div>
      ${ROWS.map(r => `
      <button type="button" class="toggle-row" role="switch" data-sound-pref="${r.name}" aria-checked="${prefs[r.name] ? 'true' : 'false'}">
        <span class="toggle-row-icon">${r.icon()}</span>
        <span class="toggle-row-label">${r.label}</span>
        <span class="toggle-switch" aria-hidden="true"></span>
      </button>`).join('')}`;
}

function syncSwitches() {
  const prefs = soundPrefs.get();
  document.querySelectorAll('[data-sound-pref]').forEach(btn => {
    btn.setAttribute('aria-checked', prefs[btn.dataset.soundPref] ? 'true' : 'false');
  });
}

function setupSoundSettings() {
  document.querySelectorAll('.auth-sound-section').forEach(section => {
    if (!section.querySelector('[data-sound-pref]')) section.innerHTML = sectionHtml();
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-sound-pref]');
    if (!btn) return;
    e.stopPropagation();
    const name = btn.dataset.soundPref;
    const on = !soundPrefs.isOn(name);
    soundPrefs.set(name, on);
    // bật lại → nghe thử ngay
    if (on && name === 'effects') sfx.key();
    if (on && name === 'voice') audioPlayer.speak('Hello');
  });

  soundPrefs.subscribe(syncSwitches);
  window.addEventListener('storage', (e) => {
    if (e.key === SOUND_PREFS_KEY || e.key === LEGACY_WORDRAIN_SOUND_KEY || e.key === null) syncSwitches();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupSoundSettings);
} else {
  setupSoundSettings();
}
