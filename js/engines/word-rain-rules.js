// ==========================================================================
// MYENGLISHLIB - MƯA TỪ: QUY TẮC ĐÁP ÁN (thuần, chạy được trong Node để test)
// ==========================================================================

// ---- Chuẩn hoá đáp án ----------------------------------------------------
export function normalizeAnswer(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’'.\-\s]/g, '');
}

/** Các cách gõ được chấp nhận: "blond(e)" → blond, blonde; "leaf/leaves" → leaf, leaves */
export function acceptedAnswers(word) {
  if (!word || word.includes('...')) return [];
  const s = word.replace(/’/g, "'");
  const bases = new Set([s.replace(/[()]/g, ''), s.replace(/\([^)]*\)/g, '')]);
  const out = new Set();
  bases.forEach(base => {
    let combos = [''];
    base.trim().split(/\s+/).forEach(tok => {
      const alts = tok.split('/').filter(Boolean);
      combos = combos.flatMap(c => alts.map(a => (c ? c + ' ' : '') + a));
    });
    combos.forEach(c => { const n = normalizeAnswer(c); if (n) out.add(n); });
  });
  return [...out];
}

/**
 * Tốc độ rơi người chơi chọn. `fall` = số giây một ô rơi tới vạch đáy; `points` = hệ số điểm
 * để bảng xếp hạng vẫn công bằng (rơi chậm dễ hơn nên ít điểm hơn).
 */
export const SPEEDS = Object.freeze([
  Object.freeze({ id: 'slow', label: 'Chậm', fall: 16, points: 0.8 }),
  Object.freeze({ id: 'normal', label: 'Vừa', fall: 12, points: 1 }),
  Object.freeze({ id: 'fast', label: 'Nhanh', fall: 8, points: 1.25 })
]);
export const DEFAULT_SPEED = 'normal';
export function speedById(id) {
  return SPEEDS.find(s => s.id === id) || SPEEDS.find(s => s.id === DEFAULT_SPEED);
}

/**
 * Điểm một từ: (5 + số chữ cái) × combo (tối đa x5) × hệ số tốc độ, làm tròn.
 * "go" x1 = 7, "supermarket" x1 = 16; ở tốc độ Nhanh "supermarket" x1 = 20.
 */
export const MAX_COMBO_MULTIPLIER = 5;
export function wordPoints(word, combo, speedFactor = 1) {
  const letters = normalizeAnswer(hintWord(word)).length;
  return Math.round((5 + letters) * Math.min(Math.max(combo, 1), MAX_COMBO_MULTIPLIER) * speedFactor);
}

export function promptOf(item) {
  let p = String(item.meaning_vi || '').split(';')[0].trim();
  if (p.length > 28 && p.includes(',')) p = p.split(',')[0].trim();
  return p;
}

/**
 * Cách viết dùng để hiện gợi ý và phát âm: bỏ phần trong ngoặc, mỗi chữ lấy cách viết đầu tiên.
 * "blond(e)" → "blond", "leaf/leaves" → "leaf", "city/town center" → "city center"
 */
export function hintWord(word) {
  return word.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/)
    .map(tok => tok.split('/').filter(Boolean)[0] || '').filter(Boolean).join(' ');
}

/**
 * Gợi ý chia hai phần để tô màu: `done` là các chữ đã gõ đúng (lộ ra), `rest` là phần còn lại.
 * Mặc định lộ chữ cái đầu của mỗi từ. Nếu `typed` (đã chuẩn hoá) không phải phần đầu của
 * cách viết gợi ý thì không lộ thêm chữ nào. Hiển thị với white-space: pre để giữ khoảng cách giữa các từ.
 */
export function fillHint(word, typed = '') {
  const clean = hintWord(word);
  const reveal = typed && normalizeAnswer(clean).startsWith(typed) ? typed.length : 0;
  let letters = 0;
  let cut = 0;      // vị trí cắt giữa phần đã gõ và phần còn lại trong chuỗi kết quả
  let out = '';
  clean.split(/\s+/).forEach((part, pi) => {
    if (pi > 0) out += '   ';
    part.split('').forEach((ch, i) => {
      if (i > 0) out += ' ';
      const isLetter = normalizeAnswer(ch) !== '';
      const typedHere = isLetter && letters < reveal;
      if (isLetter) letters++;
      const shown = typedHere || !isLetter || i === 0 || part[i - 1] === '-';
      out += shown ? ch : '_';
      if (typedHere) cut = out.length;
    });
  });
  return { done: out.slice(0, cut), rest: out.slice(cut) };
}

export function hintOf(word, typed = '') {
  const { done, rest } = fillHint(word, typed);
  return done + rest;
}
