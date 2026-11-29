// ==========================================================================
// MYENGLISHLIB - ÂM THANH HIỆU ỨNG (Web Audio, không cần file âm thanh)
// Tiếng ngắn, nhỏ, tổng hợp bằng oscillator. AudioContext chỉ được tạo ở lần
// phát đầu tiên (sau thao tác của người dùng) để trình duyệt cho phép phát.
// Tắt "Âm Hiệu Ứng" trong menu tài khoản (soundPrefs.effects) → mọi tiếng tự im,
// nơi gọi không cần tự kiểm tra.
// ==========================================================================

import { soundPrefs } from '../core/sound-prefs.js';

const MASTER_VOLUME = 0.18;
/** Cứ chừng này câu đúng liên tiếp thì có tiếng "đạt mốc" */
export const STREAK_MILESTONE = 5;

// Thang ngũ cung trưởng (nửa cung tính từ C5): bậc nào cũng nghe "đi lên" rõ ràng,
// không lạc giọng như đi từng nửa cung.
const LADDER_ROOT = 523.25;
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const ladderFreq = (i) => LADDER_ROOT * Math.pow(2, LADDER[Math.min(i, LADDER.length - 1)] / 12);

/**
 * Hai nốt của tiếng "ting" ở combo `combo`: bậc combo−1 → bậc combo.
 * Nốt đầu của combo sau = nốt cuối của combo trước, nên chuỗi đúng liên tiếp nghe như
 * một cái thang đi lên liền mạch (không có chỗ nào tụt xuống). Hết thang thì giữ nốt cao nhất.
 */
export function comboNotes(combo = 1) {
  const i = Math.max(Math.floor(combo) || 1, 1) - 1;
  return [ladderFreq(i), ladderFreq(i + 1)];
}

/** Mẫu rung (ms): đúng một nhịp ngắn, sai hai nhịp, ăn mừng ba nhịp */
export const HAPTIC = Object.freeze({ correct: 12, wrong: [30, 40, 30], celebrate: [20, 60, 20] });

/** Nốt chuông gõ phím: C6 D6 E6 G6 A6 (ngũ cung) — gõ liền nghe như một đoạn nhạc, không chói */
export const KEY_NOTES = Object.freeze([1046.5, 1174.7, 1318.5, 1568, 1760]);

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
    if (!soundPrefs.isOn('effects')) return;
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

  /** Gõ đúng: "ting-ting" leo dần theo combo (xem comboNotes) */
  hit(combo = 1) {
    const [a, b] = comboNotes(combo);
    this.tone(a, { dur: 0.12, type: 'triangle', gain: 0.9 });
    this.tone(b, { at: 0.07, dur: 0.18, type: 'triangle', gain: 0.7 });
  }

  /** Gõ phím: "chuông pha lê" — một nốt chuông nhỏ ngẫu nhiên trên thang ngũ cung */
  key() {
    const f = KEY_NOTES[Math.floor(Math.random() * KEY_NOTES.length)];
    this.tone(f, { dur: 0.12, type: 'sine', gain: 0.25 });
    this.tone(f * 2, { dur: 0.06, type: 'sine', gain: 0.06 });
  }

  /** Hiện màn kết quả: hợp âm rải nhẹ nhàng */
  result() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, { at: i * 0.09, dur: 0.32, type: 'sine', gain: 0.55 }));
  }

  /** Đấu 2 người: đối thủ giành mất thẻ — "tưng" đi xuống, nhẹ hơn tiếng lỡ */
  taken() {
    this.tone(520, { dur: 0.09, type: 'triangle', gain: 0.7 });
    this.tone(390, { at: 0.07, dur: 0.14, type: 'triangle', gain: 0.63 });
  }

  /**
   * Lỡ từ: tiếng "bụp" trầm. Cao độ đủ để loa điện thoại (cắt dưới ~400 Hz) vẫn phát ra,
   * thêm bồi âm quãng tám cho rõ.
   */
  miss() {
    this.tone(330, { dur: 0.28, type: 'triangle', gain: 0.9, slideTo: 165 });
    this.tone(660, { dur: 0.16, type: 'sine', gain: 0.35, slideTo: 330 });
  }

  /** Trả lời sai / gõ sai / Enter sai: "uh-oh" nhẹ, hai nốt tròn đi xuống (La → Fa) */
  wrong() {
    this.tone(440, { dur: 0.13, type: 'triangle', gain: 0.6 });
    this.tone(880, { dur: 0.1, type: 'sine', gain: 0.2 });
    this.tone(349.2, { at: 0.12, dur: 0.2, type: 'triangle', gain: 0.57 });
    this.tone(698.5, { at: 0.12, dur: 0.14, type: 'sine', gain: 0.19 });
  }

  /**
   * Tích tắc (10 giây cuối, đếm ngược): "tinh" chuông đồng hồ; 3 giây cuối lên một nốt.
   * Thêm nốt thấp hơn một quãng tám cho tiếng có "thân", nghe rõ cả trên loa điện thoại.
   */
  tick(urgent = false) {
    const f = urgent ? 2093 : 1760;
    this.tone(f, { dur: 0.12, type: 'sine', gain: 0.55 });
    this.tone(f / 2, { dur: 0.1, type: 'sine', gain: 0.3 });
  }

  /**
   * Đạt mốc combo: hai tiếng "lấp lánh" cao hơn đúng một quãng tám nốt cuối của combo hiện tại.
   * Cùng tên nốt nên tai nghe như ánh sáng của chính tiếng "ting", không thành một giai điệu
   * riêng cao vút — nhờ vậy tiếng "ting" của combo kế tiếp không nghe như bị tụt xuống.
   */
  milestone(combo = STREAK_MILESTONE, at = 0.12) {
    const top = comboNotes(combo)[1] * 2;
    this.tone(top, { at, dur: 0.14, type: 'sine', gain: 0.63 });
    this.tone(top, { at: at + 0.1, dur: 0.22, type: 'sine', gain: 0.5 });
  }

  /** Phá kỷ lục: kèn chiến thắng ngắn */
  fanfare() {
    [523, 659, 784].forEach((f, i) => this.tone(f, { at: i * 0.1, dur: 0.16, type: 'triangle', gain: 0.75 }));
    this.tone(1047, { at: 0.32, dur: 0.45, type: 'triangle', gain: 0.85 });
    this.tone(784, { at: 0.32, dur: 0.45, type: 'sine', gain: 0.4 });
    this.buzz(HAPTIC.celebrate);
  }

  /**
   * Rung ngắn trên điện thoại hỗ trợ (Android; iPhone không có trên web).
   * Đi chung công tắc "Âm Hiệu Ứng": tắt âm là tắt rung.
   */
  buzz(pattern) {
    if (!soundPrefs.isOn('effects')) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    // Chưa chạm trang lần nào thì trình duyệt chặn rung (và ghi cảnh báo ra console): bỏ qua luôn
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try { navigator.vibrate(pattern); } catch (e) { /* trình duyệt chặn: bỏ qua */ }
  }

  /**
   * Trả lời một câu (Trắc nghiệm, Ghép câu, Điền từ, Sổ từ sai): đúng → "ting" cao dần theo
   * chuỗi đúng liên tiếp `streak` (tính cả câu này), mỗi STREAK_MILESTONE câu thêm tiếng mốc;
   * sai → "bẹp". Kèm rung ngắn (đúng: một nhịp, sai: hai nhịp).
   */
  answer(correct, streak = 1) {
    if (!correct) { this.wrong(); this.buzz(HAPTIC.wrong); return; }
    this.hit(streak);
    this.buzz(HAPTIC.correct);
    if (streak > 0 && streak % STREAK_MILESTONE === 0) this.milestone(streak);
  }

  /** Hết giờ: hai nốt đi xuống */
  end() {
    this.tone(784, { dur: 0.18, type: 'triangle', gain: 0.7 });
    this.tone(523, { at: 0.16, dur: 0.35, type: 'triangle', gain: 0.7 });
  }
}

export const sfx = new SoundEffects();
