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

/**
 * Phần đầu dài nhất của chữ đang gõ `raw` còn khớp đầu một đáp án nào đó (`answers`: đáp án đã chuẩn hoá).
 * Ô gõ chỉ giữ phần này: thẻ "eat", gõ "ear" → còn "ea". Không khớp gì → ''.
 */
export function longestTypablePrefix(raw, answers) {
  const text = String(raw || '');
  const list = [...answers];
  for (let i = text.length; i > 0; i--) {
    const part = text.slice(0, i);
    const n = normalizeAnswer(part);
    if (!n || list.some(a => a.startsWith(n))) return part;
  }
  return '';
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

/** Vị trí dấu phẩy đầu tiên nằm ngoài ngoặc, -1 nếu không có ("gửi (thư, tin nhắn)" → -1) */
function topLevelComma(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) return i;
  }
  return -1;
}

/** Nghĩa hiện trên thẻ: phần trước ";", nghĩa dài thì cắt ở dấu phẩy đầu tiên ngoài ngoặc (không cắt giữa ngoặc) */
export function promptOf(item) {
  let p = String(item.meaning_vi || '').split(';')[0].trim();
  if (p.length > 28) {
    const cut = topLevelComma(p);
    if (cut > 0) p = p.slice(0, cut).trim();
  }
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

// ==========================================================================
// LÀN THẺ — chia khung mưa thành làn đều theo chiều ngang. Khung đổi cỡ giữa trận
// (xoay máy, kéo cửa sổ) thì đặt lại thẻ theo làn, không giữ toạ độ px cũ.
// ==========================================================================

const LANE_MARGIN = 10;           // thẻ cách mép khung tối thiểu (px)

/** Số làn theo bề rộng khung mưa: điện thoại 2 làn, máy tính 3 làn */
export function laneCountFor(areaW) {
  return areaW < 520 ? 2 : 3;
}

/** Toạ độ x (mép trái) của thẻ rộng tileW đặt giữa làn `lane`, kẹp trong khung */
export function laneX(areaW, lanes, lane, tileW) {
  const center = (areaW / lanes) * (lane + 0.5);
  return Math.min(Math.max(LANE_MARGIN, center - tileW / 2), Math.max(LANE_MARGIN, areaW - tileW - LANE_MARGIN));
}

/**
 * Khung mưa đổi cỡ: làn cũ → làn tương ứng của số làn mới, x đặt lại giữa làn,
 * y giữ tỉ lệ quãng đã rơi (đáy thẻ / vạch đáy) để thẻ không tụt hay nhảy vượt vạch.
 * @param {{lane:number, lanes:number, y:number, h:number}} tile
 * @param {{areaW:number, w:number, h:number, floorY:number, prevFloorY:number}} box  w/h: cỡ thẻ đo lại
 * @returns {{lane:number, lanes:number, x:number, y:number}}
 */
export function refitTile(tile, { areaW, w, h, floorY, prevFloorY }) {
  const lanes = laneCountFor(areaW);
  const lane = lanes === tile.lanes
    ? tile.lane
    : Math.min(lanes - 1, Math.max(0, Math.floor(((tile.lane + 0.5) / tile.lanes) * lanes)));
  const ratio = prevFloorY > 0 ? floorY / prevFloorY : 1;
  const y = (tile.y + tile.h) * ratio - h;
  return { lane, lanes, x: laneX(areaW, lanes, lane, w), y };
}

/**
 * Chiều cao khung mưa khi bàn phím ảo đang mở (điện thoại): HUD + khung mưa + ô gõ phải nằm
 * gọn trong vùng nhìn thấy (visualViewport). Không cao hơn khung mặc định, không thấp hơn minH.
 * @param {{viewportH:number, topCover?:number, bottomCover?:number, chromeH:number, gap?:number, minH?:number, maxH?:number}} m
 *   topCover: header dính đè lên trên; bottomCover: phần thanh điều hướng đáy đè lên vùng nhìn thấy;
 *   chromeH: phần khung chơi ngoài khung mưa (HUD, thanh giờ, ô gõ, viền); gap: khoảng hở trên/dưới
 */
export function keyboardAreaHeight({ viewportH, topCover = 0, bottomCover = 0, chromeH, gap = 8, minH = 220, maxH = Infinity }) {
  const fit = Math.floor(viewportH - topCover - bottomCover - chromeH - gap * 2);
  return Math.min(maxH, Math.max(minH, fit));
}

// ==========================================================================
// ĐẤU 2 NGƯỜI — lịch thẻ tất định: hai máy cùng seed + cùng giờ bắt đầu thì thấy
// cùng một màn mưa (cùng từ, cùng thứ tự, cùng làn) mà không cần đồng bộ vị trí.
// ==========================================================================

export const DUEL_SECONDS = 120;          // một trận
export const DUEL_FALL_SECONDS = 12;      // tốc độ cố định "Vừa" để công bằng
export const DUEL_SPAWN_MS = 3000;        // cứ 3 giây ra một thẻ (≈ 4 thẻ cùng lúc)
export const DUEL_COUNTDOWN_MS = 4000;    // đếm ngược trước khi mưa bắt đầu
export const DUEL_TILE_COUNT = Math.ceil((DUEL_SECONDS * 1000) / DUEL_SPAWN_MS);

/** PRNG mulberry32: cùng seed → cùng dãy số trên mọi máy */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Xáo trộn tất định (Fisher–Yates với seededRandom), không đổi mảng gốc */
export function seededShuffle(items, seed) {
  const rand = seededRandom(seed);
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Làn của từng thẻ (0..lanes-1), thẻ sau không cùng làn với thẻ ngay trước.
 * Mỗi máy tự tính theo số làn của mình (điện thoại 2 làn, máy tính 3 làn).
 */
export function duelLanes(seed, count, lanes) {
  const rand = seededRandom((seed ^ 0x9E3779B9) >>> 0);
  const out = [];
  for (let k = 0; k < count; k++) {
    let lane = Math.floor(rand() * lanes);
    if (lanes > 1 && k > 0 && lane === out[k - 1]) lane = (lane + 1 + Math.floor(rand() * (lanes - 1))) % lanes;
    out.push(lane);
  }
  return out;
}

/** Thẻ thứ k của trận: từ nào và xuất hiện lúc nào (ms kể từ lúc mưa bắt đầu) */
export function duelTile(k, wordIds) {
  return { k, wordId: wordIds[k % wordIds.length], spawnMs: k * DUEL_SPAWN_MS };
}

/** Tổng điểm và số thẻ mỗi người từ danh sách lượt giành thẻ [{uid, points}] */
export function duelTally(claims, uids) {
  const tally = Object.fromEntries(uids.map(u => [u, { score: 0, words: 0 }]));
  claims.forEach(c => {
    if (!tally[c.uid]) return;
    tally[c.uid].score += Number(c.points) || 0;
    tally[c.uid].words += 1;
  });
  return tally;
}

/**
 * Thẻ k được coi là LỠ khi tới mốc này (ms kể từ lúc mưa bắt đầu) mà chưa ai phá:
 * lúc chạm đáy + một khoảng chờ cho lượt phá đang trên đường về server.
 */
export const DUEL_MISS_GRACE_MS = 900;
export function duelTileDeadline(k) {
  return k * DUEL_SPAWN_MS + DUEL_FALL_SECONDS * 1000 + DUEL_MISS_GRACE_MS;
}

/** Vào lại lượt đang chơi dở chỉ khi còn ít nhất chừng này thời gian */
export const DUEL_REJOIN_MIN_LEFT_MS = 8000;

/** Thời gian còn lại của lượt (ms, giờ server), tính cả đếm ngược; ≤ 0 = đã hết giờ */
export function duelTimeLeftMs(startedAtMs, nowMs) {
  return startedAtMs + DUEL_COUNTDOWN_MS + DUEL_SECONDS * 1000 - nowMs;
}

/** Người chơi vừa rời (tải lại trang, lỡ đóng tab) còn vào lại được lượt này không */
export function canRejoinDuel(startedAtMs, nowMs) {
  return Number.isFinite(startedAtMs) && startedAtMs > 0
    && duelTimeLeftMs(startedAtMs, nowMs) >= DUEL_REJOIN_MIN_LEFT_MS;
}

/**
 * Điểm đội TẤT ĐỊNH từ chuỗi lượt phá thẻ — hai máy có cùng dữ liệu thì ra cùng kết quả.
 * Duyệt thẻ theo thứ tự k: thẻ có người phá → combo+1, điểm = wordPoints(từ, combo);
 * thẻ đã quá hạn (duelTileDeadline) mà không ai phá → lỡ, combo về 0; thẻ còn đang rơi → bỏ qua.
 * Không dùng `points` máy gửi lên, nên không ai tự khai điểm được.
 *
 * @param {{ claims: Map<number,{uid:string}>|Array<{k:number,uid:string}>, uids: string[],
 *           wordOf: (k:number) => string|null, elapsedMs: number }} input
 *   elapsedMs: thời gian trận đã trôi qua (dùng ∞ hoặc ≥ hết trận khi chốt kết quả)
 * @returns {{ score, words, combo, bestCombo, perUser: Object<string,{score,words}>, missed: number[] }}
 */
export function teamTally({ claims, uids, wordOf, elapsedMs }) {
  const byK = claims instanceof Map ? claims : new Map(claims.map(c => [c.k, c]));
  const perUser = Object.fromEntries(uids.map(u => [u, { score: 0, words: 0 }]));
  const endMs = DUEL_SECONDS * 1000;
  let score = 0, words = 0, combo = 0, bestCombo = 0;
  const missed = [];
  for (let k = 0; k < DUEL_TILE_COUNT; k++) {
    const word = wordOf(k);
    if (!word) continue;
    const claim = byK.get(k);
    if (claim && perUser[claim.uid]) {
      combo++;
      bestCombo = Math.max(bestCombo, combo);
      const pts = wordPoints(word, combo, 1);
      score += pts;
      words++;
      perUser[claim.uid].score += pts;
      perUser[claim.uid].words++;
      continue;
    }
    // chỉ tính lỡ cho thẻ đã quá hạn VÀ chạm đáy trước khi hết giờ (thẻ còn rơi lúc hết giờ không tính)
    const deadline = duelTileDeadline(k);
    if (elapsedMs >= deadline && deadline - DUEL_MISS_GRACE_MS <= endMs) {
      combo = 0;
      missed.push(k);
    }
  }
  return { score, words, combo, bestCombo, perUser, missed };
}

/**
 * Đồng đội có đang giữ thẻ k không. Hai người cùng giữ một thẻ: mốc giờ server bắt đầu giữ
 * sớm hơn thắng; bằng nhau → chủ phòng thắng. `lockAtMs` của mình là ước tính giờ server
 * (Date.now() + offset) cho tới khi server xác nhận, nên không bao giờ là "vô cực".
 */
export function mateHoldsTile(k, mine, mate, iAmHost) {
  if (k == null || mate.k !== k) return false;
  if (mine.k !== k) return true;
  if (mate.lockAtMs !== mine.lockAtMs) return mate.lockAtMs < mine.lockAtMs;
  return !iAmHost;
}
