// ==========================================================================
// MYENGLISHLIB - ĂN MỪNG ĐẠT MỤC TIÊU HÔM NAY
// Nạp ở cuối partials/header.html (mọi trang). Khi storage báo vừa đạt mục tiêu
// (EVENTS.DAILY_GOAL_REACHED): thông báo + pháo giấy hai góc + kèn, mỗi ngày một lần.
// ==========================================================================

import { eventBus, EVENTS } from '../utils/event-bus.js';
import { showToast } from './notification-modal.js';
import { celebrate } from './confetti.js';
import { sfx } from '../shared/sfx.js';

const CELEBRATED_KEY = 'myenglishlib_goal_celebrated';

function celebratedToday(today) {
  try { return localStorage.getItem(CELEBRATED_KEY) === today; } catch (e) { return false; }
}

eventBus.on(EVENTS.DAILY_GOAL_REACHED, ({ goal } = {}) => {
  const today = new Date().toDateString();
  if (celebratedToday(today)) return;
  try { localStorage.setItem(CELEBRATED_KEY, today); } catch (e) {}
  showToast({ message: `Đạt mục tiêu hôm nay: ${goal} từ!`, type: 'success', duration: 4000 });
  celebrate();
  sfx.fanfare();
});
