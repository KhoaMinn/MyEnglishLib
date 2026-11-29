// ==========================================================================
// MYENGLISHLIB - MỤC "CÀI ĐẶT" TRONG MENU TÀI KHOẢN
// Ba công tắc đầu (cả khi chưa đăng nhập): Âm Hiệu Ứng (sfx), Giọng Đọc (tự đọc)
// và Chuyển Động Mượt (hoạt ảnh + Hạt, mặc định bật). Công tắc thứ tư (Thông Báo)
// nằm ở đầu .auth-app-section (app-settings.js), liền ngay bên dưới.
// Nạp ở cuối partials/header.html; điền vào chỗ trống <div class="auth-sound-section">.
// Trạng thái ở js/core/sound-prefs.js và js/core/motion/motion-pref.js
// (localStorage, đổi ở tab khác cũng cập nhật).
// ==========================================================================

import { soundPrefs, SOUND_PREFS_KEY, LEGACY_WORDRAIN_SOUND_KEY } from '../core/sound-prefs.js';
import { motionPref, MOTION_PREF_KEY, MOTION_OFF_CLASS } from '../core/motion/motion-pref.js';
import { sfx } from '../shared/sfx.js';
import { audioPlayer } from '../shared/audio.js';
import { ICONS } from '../utils/icons.js';

const ROWS = [
  { name: 'effects', label: 'Âm Hiệu Ứng', icon: () => ICONS.music(16) },
  { name: 'voice', label: 'Giọng Đọc', icon: () => ICONS.speakerLoud(16) }
];

function rowHtml(attr, value, label, icon, on) {
  return `
      <button type="button" class="toggle-row" role="switch" ${attr}="${value}" aria-checked="${on ? 'true' : 'false'}">
        <span class="toggle-row-icon">${icon}</span>
        <span class="toggle-row-label">${label}</span>
        <span class="toggle-switch" aria-hidden="true"></span>
      </button>`;
}

function sectionHtml() {
  const prefs = soundPrefs.get();
  return `
      <div class="auth-theme-header">${ICONS.sliders(14)}<span>Cài Đặt</span></div>
      ${ROWS.map(r => rowHtml('data-sound-pref', r.name, r.label, r.icon(), prefs[r.name])).join('')}
      ${rowHtml('data-motion-pref', 'motion', 'Chuyển Động Mượt', ICONS.sparkles(16), motionPref.isOn())}`;
}

/** Đặt class trên <html> theo công tắc (CSS tắt hoạt ảnh khi có html.motion-off) */
function applyMotion(on = motionPref.isOn()) {
  document.documentElement.classList.toggle(MOTION_OFF_CLASS, !on);
}

function syncSwitches() {
  const prefs = soundPrefs.get();
  document.querySelectorAll('[data-sound-pref]').forEach(btn => {
    btn.setAttribute('aria-checked', prefs[btn.dataset.soundPref] ? 'true' : 'false');
  });
  const motionOn = motionPref.isOn();
  document.querySelectorAll('[data-motion-pref]').forEach(btn => {
    btn.setAttribute('aria-checked', motionOn ? 'true' : 'false');
  });
  applyMotion(motionOn);
}

function setupSoundSettings() {
  applyMotion();
  document.querySelectorAll('.auth-sound-section').forEach(section => {
    if (!section.querySelector('[data-sound-pref]')) section.innerHTML = sectionHtml();
  });

  document.addEventListener('click', (e) => {
    const motionBtn = e.target.closest?.('[data-motion-pref]');
    if (motionBtn) {
      e.stopPropagation();
      motionPref.set(!motionPref.isOn());
      return;
    }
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
  motionPref.subscribe(syncSwitches);
  window.addEventListener('storage', (e) => {
    if (e.key === SOUND_PREFS_KEY || e.key === LEGACY_WORDRAIN_SOUND_KEY || e.key === MOTION_PREF_KEY || e.key === null) syncSwitches();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupSoundSettings);
} else {
  setupSoundSettings();
}
