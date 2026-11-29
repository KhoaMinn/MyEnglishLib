// ==========================================================================
// MYENGLISHLIB - HẠT (particles)
// Bắn Hạt từ một phần tử hoặc một điểm trên màn hình khi người học làm đúng /
// đạt được gì đó (style guide §4.3). Mức Hạt theo chuỗi đúng do
// js/core/motion/feedback.js quyết định; file này chỉ vẽ.
// Hạt nằm trên lớp .fx-layer cố định (CSS ở cuối css/style.css), chỉ animate
// transform/opacity. Tự bỏ qua khi máy bật "giảm chuyển động".
// ==========================================================================

import { answerBurst as answerBurstRule, isLowEndDevice, scaleForDevice } from '../core/motion/feedback.js';

const SHAPES = {
  star: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 21s-7.5-4.6-10-9.3C.4 8.6 2.3 4.5 6.2 4.5c2.3 0 3.8 1.3 5.8 3.5 2-2.2 3.5-3.5 5.8-3.5 3.9 0 5.8 4.1 4.2 7.2C19.5 16.4 12 21 12 21z"/></svg>'
};

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function isLowEnd() {
  return typeof navigator !== 'undefined' && isLowEndDevice(navigator.hardwareConcurrency);
}

/**
 * Bắn Hạt toả ra từ điểm (x, y) theo toạ độ màn hình.
 * @param {object} opts
 *   count, distance (px), colors (tên token CSS, ví dụ '--accent-green'),
 *   shape ('star' | 'heart' | null): hình xen giữa các chấm tròn, shapeEvery: cứ n hạt có một hình,
 *   wave: thêm sóng lan, spreadX: hệ số toả ngang (phần tử dài thì > 1), rise: kéo hạt lên trên (px)
 */
export function burstAt(x, y, {
  count = 12, distance = 60, colors = ['--accent-green', '--accent-yellow'],
  shape = null, shapeEvery = 1, wave = false, spreadX = 1, rise = 0
} = {}) {
  if (typeof document === 'undefined' || prefersReducedMotion() || count <= 0) return;
  const layer = document.createElement('div');
  layer.className = 'fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.transform = `translate(${x}px, ${y}px)`;
  document.body.appendChild(layer);

  if (wave) {
    const w = document.createElement('i');
    w.className = 'fx-wave';
    layer.appendChild(w);
    w.animate([{ transform: 'scale(0.4)', opacity: 1 }, { transform: 'scale(5)', opacity: 0 }],
      { duration: 600, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  }

  let longest = 0;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    const color = `var(${colors[i % colors.length]})`;
    if (shape && SHAPES[shape] && i % shapeEvery === 0) {
      p.className = 'fx-shape';
      p.innerHTML = SHAPES[shape];
      p.style.color = color;
    } else {
      p.className = 'fx-dot';
      p.style.background = color;
    }
    layer.appendChild(p);

    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const d = distance * (0.6 + Math.random() * 0.6);
    const dx = Math.cos(angle) * d * spreadX;
    const dy = Math.sin(angle) * d * 0.85 - rise;
    const spin = (Math.random() - 0.5) * 320;
    const duration = 600 + Math.random() * 250;
    longest = Math.max(longest, duration);
    p.animate([
      { transform: 'translate(0, 0) scale(0.3)', opacity: 1 },
      { transform: `translate(${dx * 0.85}px, ${dy * 0.85 - 10}px) scale(1.15) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy + 18}px) scale(0.2) rotate(${spin}deg)`, opacity: 0 }
    ], { duration, easing: 'cubic-bezier(.15,.8,.25,1)', fill: 'forwards' });
  }
  setTimeout(() => layer.remove(), longest + 200);
}

/** Bắn Hạt từ tâm phần tử `el`. Phần tử dài (nút đáp án) thì toả ngang rộng hơn. */
export function burstFrom(el, opts = {}) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return;
  const r = el.getBoundingClientRect();
  const spreadX = opts.spreadX ?? Math.min(1.6, Math.max(1, r.width / Math.max(r.height, 1) / 2.5));
  burstAt(r.left + r.width / 2, r.top + r.height / 2, { ...opts, spreadX });
}

/** Trả lời đúng: Hạt mạnh dần theo chuỗi đúng liên tiếp (tính cả câu này). */
export function answerBurst(el, streak = 1) {
  const rule = answerBurstRule(streak, { lowEnd: isLowEnd() });
  burstFrom(el, {
    count: rule.count,
    distance: rule.distance,
    colors: rule.colors,
    shape: rule.stars ? 'star' : null,
    shapeEvery: 3,
    wave: rule.wave
  });
}

/** Bấm "Đã Nhớ": ngôi sao vàng/màu chủ đạo. */
export function starBurst(el) {
  burstFrom(el, { count: scaleForDevice(10, isLowEnd()), distance: 66, colors: ['--accent-yellow', '--primary-blue'], shape: 'star', spreadX: 1.2 });
}

/** Thả tim yêu thích: vài trái tim nhỏ bay lên. */
export function heartBurst(el) {
  burstFrom(el, { count: scaleForDevice(8, isLowEnd()), distance: 44, colors: ['--primary-blue', '--action-blue'], shape: 'heart', spreadX: 1, rise: 18 });
}
