// ==========================================================================
// MYENGLISHLIB - ÂM THANH HIỆU ỨNG (Web Audio, không cần file âm thanh)
// Tiếng ngắn, nhỏ, tổng hợp bằng oscillator. AudioContext chỉ được tạo ở lần
// phát đầu tiên (sau thao tác của người dùng) để trình duyệt cho phép phát.
// ==========================================================================

const MASTER_VOLUME = 0.18;

class SoundEffects {
  constructor() {
    this.ctx = null;
    this.master = null;
  }

  /** @returns {AudioContext|null} */
  context() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = MASTER_VOLUME;
        this.master.connect(this.ctx.destination);
      } catch (e) {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  /** Một nốt: tần số (Hz), bắt đầu sau `at` giây, dài `dur` giây */
  tone(freq, { at = 0, dur = 0.15, type = 'sine', gain = 1, slideTo = null } = {}) {
    const ctx = this.context();
    if (!ctx) return;
    const t0 = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** Gõ đúng: "ting-ting", cao dần theo combo */
  hit(combo = 1) {
    const step = Math.min(Math.max(combo, 1) - 1, 10);
    const base = 660 * Math.pow(2, step / 12);
    this.tone(base, { dur: 0.12, type: 'triangle', gain: 0.9 });
    this.tone(base * 1.5, { at: 0.07, dur: 0.18, type: 'triangle', gain: 0.7 });
  }

  /** Gõ phím: tiếng "tách" rất nhẹ, cao độ lệch chút cho tự nhiên */
  key() {
    this.tone(1500 + Math.random() * 400, { dur: 0.03, type: 'triangle', gain: 0.22 });
  }

  /** Hiện màn kết quả: hợp âm rải nhẹ nhàng */
  result() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, { at: i * 0.09, dur: 0.32, type: 'sine', gain: 0.55 }));
  }

  /** Lỡ từ: tiếng "bụp" trầm */
  miss() {
    this.tone(220, { dur: 0.28, type: 'sine', gain: 0.9, slideTo: 90 });
  }

  /** Gõ sai / Enter sai: tiếng "bẹp" ngắn */
  wrong() {
    this.tone(180, { dur: 0.12, type: 'square', gain: 0.25, slideTo: 140 });
  }

  /** Tích tắc 10 giây cuối */
  tick(urgent = false) {
    this.tone(urgent ? 1320 : 990, { dur: 0.05, type: 'square', gain: 0.18 });
  }

  /** Đạt mốc combo: arpeggio 3 nốt đi lên */
  milestone() {
    [784, 988, 1175].forEach((f, i) => this.tone(f, { at: i * 0.08, dur: 0.2, type: 'triangle', gain: 0.7 }));
  }

  /** Phá kỷ lục: kèn chiến thắng ngắn */
  fanfare() {
    [523, 659, 784].forEach((f, i) => this.tone(f, { at: i * 0.1, dur: 0.16, type: 'triangle', gain: 0.75 }));
    this.tone(1047, { at: 0.32, dur: 0.45, type: 'triangle', gain: 0.85 });
    this.tone(784, { at: 0.32, dur: 0.45, type: 'sine', gain: 0.4 });
  }

  /** Hết giờ: hai nốt đi xuống */
  end() {
    this.tone(784, { dur: 0.18, type: 'triangle', gain: 0.7 });
    this.tone(523, { at: 0.16, dur: 0.35, type: 'triangle', gain: 0.7 });
  }
}

export const sfx = new SoundEffects();
