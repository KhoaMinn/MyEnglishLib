// ==========================================================================
// MYENGLISHLIB - HOẠT ẢNH: QUY TẮC THUẦN (pure)
// Quyết định "bắn bao nhiêu Hạt, bay xa bao nhiêu" theo chuỗi đúng liên tiếp,
// số mảnh pháo giấy, máy yếu, và sinh đường cong lò xo cho CSS linear().
// Không đụng window/DOM: phần vẽ nằm ở js/components/particles.js và confetti.js.
// ==========================================================================

/** Chuỗi đúng từ mức này trở lên thì Hạt mạnh hơn (xem answerBurst). */
export const STREAK_WARM = 3;
export const STREAK_HOT = 5;

/** Giới hạn để không giật trên điện thoại cũ. */
export const MAX_BURST_PARTICLES = 24;
export const CELEBRATION_PIECES = 150;

/** Máy có từ chừng này nhân CPU trở xuống coi là máy yếu: giảm một nửa số hạt. */
export const LOW_END_CORES = 4;

/** Màu Hạt theo mức (tên token CSS, không kèm var()). */
const PALETTES = Object.freeze({
  1: ['--accent-green', '--accent-yellow'],
  2: ['--accent-yellow', '--accent-orange', '--accent-green'],
  3: ['--primary-blue', '--accent-yellow', '--accent-orange', '--accent-green']
});

/** `navigator.hardwareConcurrency` → máy yếu? Không biết (undefined/0) thì coi là máy thường. */
export function isLowEndDevice(cores) {
  return Number.isFinite(cores) && cores > 0 && cores <= LOW_END_CORES;
}

/** Số hạt sau khi tính máy yếu (ít nhất 1 nếu ban đầu > 0). */
export function scaleForDevice(count, lowEnd = false) {
  const n = Math.max(0, Math.round(count));
  if (!lowEnd || n === 0) return n;
  return Math.max(1, Math.round(n / 2));
}

/**
 * Hạt khi trả lời đúng, mạnh dần theo chuỗi đúng liên tiếp `streak` (tính cả câu này):
 *   1–2: chấm tròn xanh/vàng · 3–4: thêm ngôi sao, bay xa hơn · 5+: thêm sóng lan, nhiều hạt nhất.
 * @returns {{ level: 1|2|3, count: number, distance: number, stars: boolean, wave: boolean, colors: string[] }}
 */
export function answerBurst(streak = 1, { lowEnd = false } = {}) {
  const s = Math.max(1, Math.floor(Number(streak) || 1));
  const level = s >= STREAK_HOT ? 3 : s >= STREAK_WARM ? 2 : 1;
  const base = { 1: 10, 2: 16, 3: MAX_BURST_PARTICLES }[level];
  return {
    level,
    count: scaleForDevice(base, lowEnd),
    distance: { 1: 60, 2: 85, 3: 115 }[level],
    stars: level >= 2,
    wave: level === 3,
    colors: [...PALETTES[level]]
  };
}

/** Số mảnh pháo giấy cho một lần ăn mừng lớn. */
export function celebrationPieces({ lowEnd = false } = {}) {
  return scaleForDevice(CELEBRATION_PIECES, lowEnd);
}

/**
 * Đường cong lò xo tắt dần (kiểu iOS) dưới dạng CSS `linear(...)`.
 * Dùng để sinh giá trị --spring-fast / --spring-base trong css/style.css.
 */
export function springLinear({ stiffness = 170, damping = 15, mass = 1, steps = 40 } = {}) {
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (!(zeta > 0 && zeta < 1)) throw new RangeError('springLinear: cần lò xo dao động tắt dần (0 < zeta < 1)');
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  const x = t => 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
  let end = 0;
  while (end < 5 && Math.abs(1 - x(end)) > 0.001) end += 0.01;   // tới lúc gần đứng yên
  const points = [];
  for (let i = 0; i <= steps; i++) points.push(Number(x((end * i) / steps).toFixed(3)));
  points[0] = 0;
  points[points.length - 1] = 1;
  return `linear(${points.join(', ')})`;
}
