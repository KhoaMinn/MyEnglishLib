// Hàng đợi giọng đọc: câu đang đọc luôn được đọc hết, không bị câu sau cắt ngang.
//
// - Đang rảnh → đọc ngay.
// - Đang đọc → câu mới vào một ô chờ duy nhất (câu mới hơn thay câu đang chờ),
//   để bấm loa/lật thẻ liên tục không dồn thành một tràng dài.
// - Câu trùng với câu đang đọc hoặc đang chờ → bỏ qua (bấm loa nhiều lần).
// - Trình duyệt có lúc không báo "đọc xong" → hết `timeoutMs` thì tự chuyển câu.
//
// Module thuần: `play(item, done)` do bên gọi cung cấp (Web Speech trong trình duyệt,
// hàm giả trong test). `done` gọi nhiều lần cũng chỉ tính một lần.

export function estimateSpeechMs(text, rate = 1) {
  const r = rate > 0 ? rate : 1;
  return Math.round(2000 + (String(text).length * 150) / r);
}

export function createSpeechQueue({
  play,
  timeoutMs = item => estimateSpeechMs(item.text, item.rate),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let current = null;
  let waiting = null;
  let timer = null;

  const sameText = (a, b) => !!a && !!b && a.text === b.text;

  function start(item) {
    current = item;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimer(timer);
      timer = null;
      if (current === item) current = null;
      const next = waiting;
      waiting = null;
      if (next) start(next);
    };
    timer = setTimer(done, timeoutMs(item));
    try {
      play(item, done);
    } catch (err) {
      done();
      throw err;
    }
  }

  return {
    say(item) {
      if (!item || !item.text) return;
      if (!current) {
        start(item);
        return;
      }
      if (sameText(item, current) && !waiting) return;
      if (sameText(item, waiting)) return;
      waiting = item;
    },
    isBusy: () => !!current,
    pending: () => waiting,
  };
}
