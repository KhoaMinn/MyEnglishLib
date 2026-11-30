// ==========================================================================
// MYENGLISHLIB - TỰ CHUYỂN CÂU: GIAO DIỆN
// - mountAutoAdvanceSwitch(slot): công tắc "Tự Chuyển Câu" (chỉ chữ + công tắc, không khung)
//   đặt cạnh nút "Đổi Thiết Lập Bài" / "Quay Lại Danh Sách". Một công tắc chung cho mọi dạng.
// - autoAdvanceAfterCorrect(btn, kind, opts): gọi ngay sau một câu trả lời ĐÚNG (không gọi khi
//   khôi phục bài). Nút "Câu tiếp theo" chạy thanh đếm ngược rồi tự bấm; bấm tay thì sang ngay.
// Quy tắc thời gian ở js/core/practice/auto-advance.js. CSS: "TỰ CHUYỂN CÂU" trong components.css.
// ==========================================================================

import { autoAdvancePref, autoAdvanceDelay, AUTO_ADVANCE_KEY } from '../core/practice/auto-advance.js';
import { soundPrefs } from '../core/sound-prefs.js';

function syncSwitches() {
  const on = autoAdvancePref.isOn();
  document.querySelectorAll('[data-auto-advance]').forEach(b => b.setAttribute('aria-checked', on ? 'true' : 'false'));
}

let listening = false;
function listenOnce() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  autoAdvancePref.subscribe(syncSwitches);
  window.addEventListener('storage', (e) => { if (e.key === AUTO_ADVANCE_KEY || e.key === null) syncSwitches(); });
}

/** Vẽ công tắc vào `slot` (một lần). */
export function mountAutoAdvanceSwitch(slot) {
  if (!slot || slot.querySelector('[data-auto-advance]')) return;
  listenOnce();
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'auto-advance-switch';
  btn.setAttribute('role', 'switch');
  btn.dataset.autoAdvance = '';
  btn.title = 'Trả lời đúng thì tự sang câu kế';
  btn.innerHTML = '<span class="toggle-switch" aria-hidden="true"></span><span>Tự Chuyển Câu</span>';
  btn.addEventListener('click', () => autoAdvancePref.set(!autoAdvancePref.isOn()));
  slot.appendChild(btn);
  syncSwitches();
}

/**
 * Sau một câu trả lời đúng: nếu công tắc bật, nút `btn` ("Câu tiếp theo") đếm ngược rồi tự bấm.
 * Bấm tay, đổi câu (nút bị vẽ lại) hay tắt công tắc giữa chừng đều huỷ hẹn giờ.
 * @param {HTMLElement|null} btn
 * @param {'quiz'|'mistakes'|'fill-blank'|'scramble'} kind
 * @param {{ sentence?: string }} [opts] Ghép Câu: câu sẽ được tự đọc
 */
export function autoAdvanceAfterCorrect(btn, kind, { sentence = '' } = {}) {
  if (!btn || !autoAdvancePref.isOn()) return;
  const ms = autoAdvanceDelay(kind, { voiceOn: soundPrefs.isOn('voice'), sentence });
  btn.style.setProperty('--auto-advance-ms', `${ms}ms`);
  btn.classList.remove('is-auto-advancing');
  void btn.offsetWidth;                      // chạy lại thanh đếm ngược từ đầu
  btn.classList.add('is-auto-advancing');

  let timer = 0;
  let unsubscribe = () => {};
  const stop = () => {
    clearTimeout(timer);
    unsubscribe();
    btn.classList.remove('is-auto-advancing');
    btn.removeEventListener('click', stop);
  };
  btn.addEventListener('click', stop);       // bấm tay: sang ngay, bỏ hẹn giờ
  unsubscribe = autoAdvancePref.subscribe(on => { if (!on) stop(); });
  timer = setTimeout(() => {
    const ready = btn.isConnected && !btn.disabled && btn.offsetParent !== null;
    stop();
    if (ready) btn.click();                  // cùng đường đi với bấm tay
  }, ms);
}
