// ==========================================================================
// MYENGLISHLIB - PHÁO GIẤY (CONFETTI)
// launchConfetti(container) thả giấy màu rơi phủ lên container trong ~2,5 giây.
// Màu lấy từ token theme + vàng/xanh lá cố định. Tự bỏ qua khi người dùng bật
// chế độ giảm chuyển động. CSS: "CONFETTI & CELEBRATION" trong components.css.
// ==========================================================================

const COLORS = ['var(--primary-blue)', 'var(--accent-yellow)', 'var(--accent-green)', 'var(--action-blue)', 'var(--accent-orange)'];

export function launchConfetti(container, { count = 70, duration = 2600 } = {}) {
  if (!container || typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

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
