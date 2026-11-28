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

export function promptOf(item) {
  let p = String(item.meaning_vi || '').split(';')[0].trim();
  if (p.length > 28 && p.includes(',')) p = p.split(',')[0].trim();
  return p;
}

export function hintOf(word) {
  const clean = word.replace(/\([^)]*\)/g, '').split('/')[0].trim();
  return clean.split('').map((ch, i) => (i === 0 || ch === ' ' || ch === '-' ? ch : '_')).join(' ');
}
