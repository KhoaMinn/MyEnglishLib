// ==========================================================================
// MOCHI ENGLISH - WEB SPEECH AUDIO SYNTHESIS
// Speaks English words and sentences using native browser speech API
// ==========================================================================

import { showToast } from '../components/notification-modal.js';
import { soundPrefs } from '../core/sound-prefs.js';
import { createSpeechQueue } from '../core/speech-queue.js';

class AudioPlayer {
  constructor() {
    this.synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    this.voice = null;
    this.current = null;
    this.queue = createSpeechQueue({ play: (item, done) => this.play(item, done) });
    this.initVoice();
  }

  /** Đọc một câu; gọi `done` khi đọc xong. Không bao giờ cắt câu của chính app đang đọc. */
  play({ text, rate }, done) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    utterance.pitch = 1.0;
    if (this.voice) utterance.voice = this.voice;
    // Giữ tham chiếu: Chrome có thể dọn utterance trước khi đọc xong → mất tiếng
    const mine = this.current;
    this.current = utterance;
    utterance.onend = utterance.onerror = () => {
      if (this.current === utterance) this.current = null;
      done();
    };

    if (this.synth.paused) this.synth.resume();
    // Engine kẹt hoặc tiếng lạ không phải của app (không có câu nào của app đang đọc):
    // dọn rồi chờ một nhịp, vì Chrome hay nuốt câu gọi ngay sau cancel()
    if (!mine && (this.synth.speaking || this.synth.pending)) {
      this.synth.cancel();
      setTimeout(() => this.synth.speak(utterance), 60);
    } else {
      this.synth.speak(utterance);
    }
  }

  initVoice() {
    if (!this.synth) return;
    const updateVoice = () => {
      const voices = this.synth.getVoices();
      // Prefer natural English voices (Google, Daniel, Samantha, etc.)
      this.voice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha')))
                || voices.find(v => v.lang.startsWith('en'))
                || null;
    };
    updateVoice();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = updateVoice;
    }
  }

  /**
   * Đọc TỰ ĐỘNG (không do người dùng bấm nút loa): khen ở Trắc nghiệm, tự đọc câu/từ…
   * Im khi người dùng tắt "Giọng Đọc" trong menu tài khoản.
   */
  speakAuto(text, rate = 0.88) {
    if (!soundPrefs.isOn('voice')) return;
    this.speak(text, rate);
  }

  /** Đọc khi người dùng bấm nút loa — luôn đọc, không theo công tắc "Giọng Đọc" */
  speak(text, rate = 0.88) {
    if (!this.synth) {
      showToast({ message: 'Trình duyệt không hỗ trợ công nghệ phát âm Web Speech.', type: 'warning' });
      return;
    }
    if (!text || typeof text !== 'string') {
      return;
    }

    try {
      const cleanText = text.replace(/[*_#]/g, '').trim();
      if (!cleanText) return;
      // Câu đang đọc luôn được đọc hết; câu mới chờ tới lượt (xem core/speech-queue.js)
      this.queue.say({ text: cleanText, rate });
    } catch (err) {
      console.warn('SpeechSynthesis speak error:', err);
      showToast({ message: 'Không thể phát âm thanh. Vui lòng thử lại.', type: 'warning' });
    }
  }
}

export const audioPlayer = new AudioPlayer();
