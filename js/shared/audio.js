// ==========================================================================
// MOCHI ENGLISH - WEB SPEECH AUDIO SYNTHESIS
// Speaks English words and sentences using native browser speech API
// ==========================================================================

import { showToast } from '../components/notification-modal.js';
import { soundPrefs } from '../core/sound-prefs.js';

class AudioPlayer {
  constructor() {
    this.synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    this.voice = null;
    this.initVoice();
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

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = 'en-US';
      utterance.rate = rate;
      utterance.pitch = 1.0;
      if (this.voice) {
        utterance.voice = this.voice;
      }
      // Giữ tham chiếu: Chrome có thể dọn utterance trước khi đọc xong → mất tiếng
      this.current = utterance;
      utterance.onend = utterance.onerror = () => {
        if (this.current === utterance) this.current = null;
      };

      // Chrome hay nuốt mất câu nói gọi ngay sau cancel(); chỉ huỷ khi đang đọc và chờ một nhịp
      const busy = this.synth.speaking || this.synth.pending;
      if (busy) this.synth.cancel();
      if (this.synth.paused) this.synth.resume();
      clearTimeout(this.speakTimer);
      if (busy) {
        this.speakTimer = setTimeout(() => this.synth.speak(utterance), 60);
      } else {
        this.synth.speak(utterance);
      }
    } catch (err) {
      console.warn('SpeechSynthesis speak error:', err);
      showToast({ message: 'Không thể phát âm thanh. Vui lòng thử lại.', type: 'warning' });
    }
  }
}

export const audioPlayer = new AudioPlayer();
