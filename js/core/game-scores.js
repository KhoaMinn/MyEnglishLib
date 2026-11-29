// ==========================================================================
// MYENGLISHLIB - GAME SCORES (BẢNG XẾP HẠNG MINI-GAME)
// Firestore: games/{gameId}/scores/{uid} — mỗi người chỉ giữ điểm cao nhất
// ==========================================================================

import { db, auth } from './firebase.js';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  getDocs,
  query,
  orderBy,
  limit,
  where,
  getCountFromServer
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const LOCAL_BEST_PREFIX = 'myenglishlib_game_best_';
export const MAX_GAME_SCORE = 1000000;

function scoresCol(gameId) {
  return collection(db, 'games', gameId, 'scores');
}

export function getLocalBest(gameId) {
  try {
    return parseInt(localStorage.getItem(LOCAL_BEST_PREFIX + gameId), 10) || 0;
  } catch (e) {
    return 0;
  }
}

function setLocalBest(gameId, score) {
  try {
    localStorage.setItem(LOCAL_BEST_PREFIX + gameId, String(score));
  } catch (e) {}
}

/**
 * Lưu điểm nếu cao hơn kỷ lục cũ.
 * @returns {Promise<{isNewBest:boolean, best:number, saved:boolean}>}
 */
export async function submitGameScore(gameId, { score, wordsHit, bestCombo }) {
  const localBest = getLocalBest(gameId);
  let best = Math.max(localBest, score);
  if (score > localBest) setLocalBest(gameId, score);

  const user = auth.currentUser;
  if (!user) return { isNewBest: score > localBest, best, saved: false };

  const ref = doc(scoresCol(gameId), user.uid);
  const snap = await getDoc(ref);
  const cloudBest = snap.exists() ? (snap.data().score || 0) : 0;
  best = Math.max(best, cloudBest);
  setLocalBest(gameId, best);

  if (snap.exists() && score <= cloudBest) {
    return { isNewBest: false, best, saved: false };
  }

  await setDoc(ref, {
    uid: user.uid,
    displayName: (user.displayName || 'Học viên').slice(0, 100),
    photoURL: (user.photoURL || '').slice(0, 1000),
    score: Math.min(Math.max(0, Math.floor(score)), MAX_GAME_SCORE),
    wordsHit: Math.max(0, Math.floor(wordsHit)),
    bestCombo: Math.max(0, Math.floor(bestCombo)),
    updatedAt: Date.now()
  });
  return { isNewBest: true, best: score, saved: true };
}

/**
 * Kỷ lục của người chơi: lấy ngay bản trên máy, nếu đã đăng nhập thì đồng bộ với bản trên mây
 * (chơi trên máy mới vẫn thấy đúng kỷ lục). Không bao giờ ném lỗi.
 */
export async function fetchMyBest(gameId) {
  let best = getLocalBest(gameId);
  const user = auth.currentUser;
  if (!user) return best;
  try {
    const snap = await getDoc(doc(scoresCol(gameId), user.uid));
    if (snap.exists()) best = Math.max(best, snap.data().score || 0);
    setLocalBest(gameId, best);
  } catch (e) { /* offline / chưa deploy rules: dùng bản trên máy */ }
  return best;
}

/** Người đang đăng nhập (để tô dòng "bạn" trên bảng), null nếu là khách. */
export function currentPlayer() {
  const u = auth.currentUser;
  return u ? { uid: u.uid, displayName: u.displayName || 'Học viên', photoURL: u.photoURL || '' } : null;
}

/** Top N người điểm cao nhất */
export async function fetchTopScores(gameId, n = 10) {
  const snap = await getDocs(query(scoresCol(gameId), orderBy('score', 'desc'), limit(n)));
  return snap.docs.map(d => d.data());
}

/** Thứ hạng của một mức điểm (1 = cao nhất) và tổng số người chơi */
export async function fetchRankInfo(gameId, score) {
  const [above, total] = await Promise.all([
    getCountFromServer(query(scoresCol(gameId), where('score', '>', score))),
    getCountFromServer(scoresCol(gameId))
  ]);
  return { rank: above.data().count + 1, total: total.data().count };
}
