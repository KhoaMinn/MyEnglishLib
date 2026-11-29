// ==========================================================================
// MYENGLISHLIB - PHÒNG CHƠI CHUNG 2 NGƯỜI (Firestore realtime)
//
//   duels/{roomId}                  phòng: chủ phòng, khách, seed, danh sách từ, trạng thái
//   duels/{roomId}/claims/{k}       ai phá thẻ thứ k — chỉ được TẠO một lần (rules chặn ghi đè),
//                                   nên hai người cùng gõ một thẻ thì thẻ chỉ được tính một lần
//   duels/{roomId}/presence/{uid}   thẻ đang giữ + chữ đang gõ + nhịp "còn sống"
//
// Hai máy không đồng bộ vị trí thẻ: cùng seed + cùng giờ bắt đầu (giờ server) thì tự tính
// ra cùng một màn mưa (xem duelTile/duelLanes trong word-rain-rules.js).
// Mọi mốc thời gian dùng serverTimestamp (rules bắt buộc == request.time).
// ==========================================================================

import { db, auth } from './firebase.js';
import {
  collection, doc, addDoc, updateDoc, setDoc, getDocFromServer, getDocsFromServer, onSnapshot,
  query, where, orderBy, limit, runTransaction, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const ROOMS = 'duels';
const WAITING_MAX_AGE_MS = 15 * 60 * 1000;   // phòng chờ quá 15 phút coi như bỏ
export const HEARTBEAT_MS = 10 * 1000;        // chủ phòng báo "vẫn đang chờ" mỗi 10 giây
const HOST_GONE_MS = 45 * 1000;               // quá 45 giây không báo → coi như chủ phòng đã rời

const roomRef = (roomId) => doc(db, ROOMS, roomId);
const claimsCol = (roomId) => collection(db, ROOMS, roomId, 'claims');
const presenceRef = (roomId, uid) => doc(db, ROOMS, roomId, 'presence', uid);

/** Tài khoản đang đăng nhập; null nếu chưa đăng nhập (hoặc vừa bị đăng xuất ở tab khác). */
export function currentPlayer() {
  const u = auth.currentUser;
  if (!u) return null;
  return {
    uid: u.uid,
    name: (u.displayName || 'Học viên').slice(0, 100),
    photo: /^https:\/\//.test(u.photoURL || '') ? u.photoURL.slice(0, 1000) : ''
  };
}

function me() {
  const p = currentPlayer();
  if (!p) throw Object.assign(new Error('Cần đăng nhập để chơi chung'), { code: 'unauthenticated' });
  return p;
}

const tsMs = (t) => t?.toMillis?.() || 0;

// ---------------------------------------------------------------- phòng
/** Chủ phòng tạo phòng chờ. Trả về id phòng. */
export async function createRoom({ wordIds, scopeLabel }) {
  const host = me();
  const ref = await addDoc(collection(db, ROOMS), {
    hostUid: host.uid,
    hostName: host.name,
    hostPhoto: host.photo,
    guestUid: null,
    guestName: '',
    guestPhoto: '',
    status: 'waiting',
    seed: Math.floor(Math.random() * 2 ** 31),
    wordIds: wordIds.slice(0, 60),
    scopeLabel: String(scopeLabel || '').slice(0, 80),
    createdAt: serverTimestamp(),
    createdAtMs: Date.now(),
    lastSeenAt: serverTimestamp()
  });
  return ref.id;
}

/** Chủ phòng báo "vẫn đang chờ" (phòng có chủ đã đóng tab sẽ tự ẩn khỏi danh sách). */
export function heartbeatRoom(roomId) {
  return updateDoc(roomRef(roomId), { lastSeenAt: serverTimestamp() }).catch(() => {});
}

/**
 * Theo dõi các phòng đang chờ, mới nhất trước (lọc + xếp theo giờ server trên Firestore,
 * cần index status ASC + createdAt DESC — firestore.indexes.json). Phòng chủ đã rời bị ẩn.
 * callback(rooms) — mỗi phòng có createdAtMs/lastSeenMs là giờ server (ms).
 */
export function watchWaitingRooms(callback, onError) {
  const q = query(
    collection(db, ROOMS),
    where('status', '==', 'waiting'),
    where('createdAt', '>', Timestamp.fromMillis(Date.now() - WAITING_MAX_AGE_MS)),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(q, snap => {
    const now = Date.now();
    const rooms = snap.docs
      .map(d => {
        const r = d.data();
        return { id: d.id, ...r, createdAtMs: tsMs(r.createdAt) || r.createdAtMs || now, lastSeenMs: tsMs(r.lastSeenAt) || now };
      })
      .filter(r => now - r.lastSeenMs < HOST_GONE_MS);
    callback(rooms);
  }, onError);
}

/**
 * Theo dõi phòng — chỉ báo bản ĐÃ ĐỒNG BỘ VỚI SERVER: bỏ bản tạm trên máy (hasPendingWrites,
 * serverTimestamp chưa có giá trị) và bản lấy từ bộ nhớ đệm (fromCache — có thể là bản cũ,
 * vd. ngay sau khi vào phòng bằng transaction, bộ đệm vẫn còn bản "chưa có khách").
 */
export function watchRoom(roomId, callback, onError) {
  return onSnapshot(roomRef(roomId), { includeMetadataChanges: true }, snap => {
    if (!snap.exists() || snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
    callback({ id: snap.id, ...snap.data() });
  }, onError);
}

/**
 * Các lượt mình đang chơi dở (status 'playing', mình là chủ phòng hoặc khách), mới nhất trước.
 * Chỉ lọc bằng so sánh bằng nên không cần index ghép; còn vào lại được không thì người gọi
 * tự xét theo startedAtMs (giờ server, ms) — xem canRejoinDuel trong word-rain-rules.js.
 */
export async function findMyPlayingRooms() {
  const { uid } = me();
  const byRole = (field) => getDocsFromServer(query(
    collection(db, ROOMS), where('status', '==', 'playing'), where(field, '==', uid)));
  const snaps = await Promise.all([byRole('hostUid'), byRole('guestUid')]);
  return snaps.flatMap(s => s.docs)
    .map(d => ({ id: d.id, ...d.data(), startedAtMs: tsMs(d.get('startedAt')) }))
    .filter(r => r.startedAtMs > 0)
    .sort((a, b) => b.startedAtMs - a.startedAtMs);
}

/** Khách vào phòng. Ném lỗi nếu phòng đã có người / đã huỷ. */
export async function joinRoom(roomId) {
  const guest = me();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef(roomId));
    const r = snap.data();
    if (!snap.exists() || r.status !== 'waiting' || r.guestUid) throw new Error('Phòng không còn trống');
    if (r.hostUid === guest.uid) throw new Error('Không thể tự vào phòng của mình');
    tx.update(roomRef(roomId), {
      guestUid: guest.uid,
      guestName: guest.name,
      guestPhoto: guest.photo,
      guestJoinedAt: serverTimestamp()
    });
  });
}

/** Khách rời phòng khi chưa bắt đầu (phòng trống lại). */
export function leaveRoom(roomId) {
  return updateDoc(roomRef(roomId), { guestUid: null, guestName: '', guestPhoto: '' }).catch(() => {});
}

/** Chủ phòng bấm giờ bắt đầu (giờ server). */
export function startRoom(roomId) {
  return updateDoc(roomRef(roomId), { status: 'playing', startedAt: serverTimestamp() });
}

export function cancelRoom(roomId) {
  return updateDoc(roomRef(roomId), { status: 'cancelled' }).catch(() => {});
}

export function finishRoom(roomId, scores) {
  return updateDoc(roomRef(roomId), {
    status: 'finished',
    hostScore: Math.max(0, Math.floor(scores.hostScore || 0)),
    guestScore: Math.max(0, Math.floor(scores.guestScore || 0))
  }).catch(() => {});
}

/**
 * Đo lệch giờ: offset = giờServer − giờMáy (ms). Ghi presence (không đọc trước) với
 * serverTimestamp, lấy mẫu có thời gian khứ hồi ngắn nhất trong `samples` lần.
 * Mốc server nằm trong [t0, t1] nên sai số ≤ nửa thời gian khứ hồi của mẫu đó.
 */
export async function measureClockOffset(roomId, samples = 2) {
  const { uid } = me();
  let best = null;
  for (let i = 0; i < samples; i++) {
    const t0 = Date.now();
    await setDoc(presenceRef(roomId, uid), { k: -1, typed: '', lockAt: serverTimestamp() }, { merge: true });
    const t1 = Date.now();
    const snap = await getDocFromServer(presenceRef(roomId, uid));
    const server = tsMs(snap.get('lockAt'));
    if (server && (!best || t1 - t0 < best.rtt)) best = { rtt: t1 - t0, offset: server - (t0 + t1) / 2 };
  }
  if (!best) throw new Error('Không đo được giờ server');
  return best.offset;
}

// ---------------------------------------------------------------- phá thẻ
/**
 * Phá thẻ thứ k. true = server nhận; false = đồng đội đã phá trước (rules không cho ghi đè),
 * hết giờ, lỗi mạng, hoặc tài khoản vừa đổi/đăng xuất ở tab khác.
 */
export async function claimTile(roomId, k, points) {
  try {
    const { uid } = me();
    await setDoc(doc(claimsCol(roomId), String(k)), {
      uid,
      points: Math.max(0, Math.min(1000, Math.floor(points))),
      at: serverTimestamp()
    });
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Mỗi lượt phá thẻ ĐÃ ĐƯỢC SERVER XÁC NHẬN → callback({ k, uid, atMs }) (atMs = giờ server lúc phá).
 * Bỏ qua bản ghi tạm trên máy (hasPendingWrites): server có thể từ chối nếu đồng đội phá trước.
 */
export function watchClaims(roomId, callback, onError) {
  const seen = new Set();
  return onSnapshot(claimsCol(roomId), { includeMetadataChanges: true }, snap => {
    snap.docChanges({ includeMetadataChanges: true }).forEach(ch => {
      const d = ch.doc;
      if (ch.type === 'removed' || seen.has(d.id) || d.metadata.hasPendingWrites) return;
      seen.add(d.id);
      callback({ k: Number(d.id), uid: d.data().uid, atMs: tsMs(d.get('at')) });
    });
  }, onError);
}

// ---------------------------------------------------------------- đang gõ (presence)
// { k: thẻ đang giữ (-1 = không), typed: chữ đang gõ, lockAt: giờ server bắt đầu giữ,
//   seq: lần giữ thứ mấy (để không nhận nhầm lockAt của lần giữ cũ), beat: nhịp còn sống }

/** Báo mình đang giữ thẻ k và gõ `typed`. `newLock` = vừa đổi sang thẻ khác (ghi lockAt mới). */
export function setPresence(roomId, { k, typed, newLock = false, seq, beat }) {
  try {
    const { uid } = me();
    const data = { k: Number.isInteger(k) ? k : -1, typed: String(typed || '').slice(0, 40) };
    if (newLock) data.lockAt = serverTimestamp();
    if (Number.isInteger(seq)) data.seq = seq;
    if (Number.isInteger(beat)) data.beat = beat;
    return setDoc(presenceRef(roomId, uid), data, { merge: true }).catch(() => {});
  } catch (e) {
    return Promise.resolve();
  }
}

/** Theo dõi "đang gõ" của cả hai người → callback(uid, { k, typed, lockAtMs, seq, beat }) khi thật sự đổi */
export function watchPresence(roomId, callback, onError) {
  const last = new Map();
  return onSnapshot(collection(db, ROOMS, roomId, 'presence'), { includeMetadataChanges: true }, snap => {
    snap.docChanges({ includeMetadataChanges: true }).forEach(ch => {
      const d = ch.doc;
      if (ch.type === 'removed' || d.metadata.hasPendingWrites) return;
      const x = d.data();
      const p = { k: Number.isInteger(x.k) ? x.k : -1, typed: x.typed || '', lockAtMs: tsMs(x.lockAt), seq: x.seq || 0, beat: x.beat || 0 };
      const key = JSON.stringify(p);
      if (last.get(d.id) === key) return;
      last.set(d.id, key);
      callback(d.id, p);
    });
  }, onError);
}
