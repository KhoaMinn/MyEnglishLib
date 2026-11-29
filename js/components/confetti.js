// ==========================================================================
// MYENGLISHLIB - PHÁO GIẤY (CONFETTI)
// launchConfetti(container) thả giấy màu rơi phủ lên container trong ~2,5 giây.
// Màu lấy từ token theme + vàng/xanh lá cố định. Tự bỏ qua khi tắt
// "Chuyển Động Mượt" (menu tài khoản). CSS: "CONFETTI & CELEBRATION" trong components.css.
// ==========================================================================

import { CELEBRATION_PIECES } from '../core/motion/feedback.js';
import { motionOff } from './particles.js';

const COLORS = ['var(--primary-blue)', 'var(--accent-yellow)', 'var(--accent-green)', 'var(--action-blue)', 'var(--accent-orange)'];

export function launchConfetti(container, { count = 70, duration = 2600 } = {}) {
  if (!container || typeof window === 'undefined') return;
  if (motionOff()) return;

  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    // vị trí, màu, độ trôi ngang, góc xoay và nhịp rơi là dữ liệu ngẫu nhiên → truyền qua biến CSS
    piece.style.setProperty('--x', `${Math.random() * 100}%`);
    piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    piece.style.setProperty('--spin', `${(Math.random() - 0.5) * 1080}deg`);
    piece.style.setProperty('--delay', `${Math.random() * 500}ms`);
    piece.style.setProperty('--fall', `${1600 + Math.random() * 1000}ms`);
    piece.style.setProperty('--color', COLORS[i % COLORS.length]);
    if (i % 3 === 0) piece.classList.add('is-round');
    layer.appendChild(piece);
  }
  if (getComputedStyle(container).position === 'static') container.classList.add('confetti-host');
  container.appendChild(layer);
  setTimeout(() => layer.remove(), duration + 600);
}

// --------------------------------------------------------------------------
// celebrate(): ăn mừng lớn ở mốc thành tích (style guide §4.3). Pháo giấy vật lý
// vẽ trên canvas phủ màn hình: bắn từ hai góc dưới, có trọng lực, lực cản, lật 3D.
// Số mảnh CELEBRATION_PIECES. Tự bỏ qua khi tắt "Chuyển Động Mượt".
// Trả về hàm stop() để dừng và gỡ canvas sớm (màn kết quả bị thay bằng câu hỏi mới).
// --------------------------------------------------------------------------

const CANVAS_TOKENS = ['--primary-blue', '--accent-yellow', '--accent-green', '--accent-orange', '--action-blue'];
const GRAVITY = 0.32;
const DRAG = 0.985;
const MAX_FRAMES = 420;     // ~7 giây ở 60fps, chặn trên phòng khi tab bị treo

const noop = () => {};

export function celebrate() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return noop;
  if (motionOff()) return noop;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return noop;
  canvas.className = 'fx-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth;
  const H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const css = getComputedStyle(document.documentElement);
  const colors = CANVAS_TOKENS.map(t => css.getPropertyValue(t).trim()).filter(Boolean);
  if (!colors.length) colors.push('#ffcb08');

  const pieces = [];
  const n = CELEBRATION_PIECES;
  for (let i = 0; i < n; i++) {
    const left = i % 2 === 0;
    const angle = ((left ? -60 : -120) * Math.PI) / 180 + (Math.random() - 0.5) * 0.7;
    const speed = 9 + Math.random() * 9;
    pieces.push({
      x: left ? -10 : W + 10, y: H * 0.85,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 4,
      w: 6 + Math.random() * 6, h: 10 + Math.random() * 8,
      rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.3,
      wob: Math.random() * Math.PI * 2, vw: 0.08 + Math.random() * 0.12,
      color: colors[i % colors.length], round: i % 5 === 0, delay: Math.random() * 18
    });
  }

  let frame = 0;
  let stopped = false;
  const draw = () => {
    if (stopped) return;
    ctx.clearRect(0, 0, W, H);
    frame++;
    let alive = 0;
    for (const p of pieces) {
      if (frame < p.delay) { alive++; continue; }
      p.vx *= DRAG;
      p.vy = p.vy * DRAG + GRAVITY;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.wob += p.vw;
      if (p.y > H + 30) continue;
      alive++;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.wob));           // lật 3D
      ctx.globalAlpha = Math.min(1, (H + 30 - p.y) / 120);
      ctx.fillStyle = p.color;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (alive && frame < MAX_FRAMES) requestAnimationFrame(draw);
    else canvas.remove();
  };
  requestAnimationFrame(draw);
  return () => {
    stopped = true;
    canvas.remove();
  };
}
