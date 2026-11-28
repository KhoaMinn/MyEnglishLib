// ==========================================================================
// MYENGLISHLIB - SYNC ENGINE
// Pure orchestration: decides what to merge, when to save, how to retry.
// No DOM, no localStorage, no firebase — everything comes in via `port` and
// `store`, timers via setTimer/clearTimer/now, so it runs in plain Node.
// ==========================================================================

import {
  mergeSameUser,
  mergeGuestIntoCloud,
  normalizeSnapshot,
  sameSnapshot,
  leaderboardStats,
  leaderboardKey
} from './merge.js';

/**
 * @param {object} opts
 * @param {{ load(uid): Promise<object|null>, save(uid, snapshot): Promise<void>,
 *           saveLeaderboard(user, stats): Promise<void> }} opts.port
 * @param {{ getSnapshot(): object, applySnapshot(s): void, hasGuestProgress(s): boolean,
 *           readMeta(): object, writeMeta(meta): void }} opts.store
 */
export function createSyncEngine({
  port,
  store,
  debounceMs = 1500,
  saveTimeoutMs = 15000,
  retryBaseMs = 10000,
  retryMaxMs = 60000,
  leaderboardHeartbeatMs = 10 * 60 * 1000,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  logger = console,
  onStatus = () => {}
} = {}) {
  let status = 'idle';
  let user = null;          // remembered for retry/leaderboard
  let ready = false;        // true only after a successful load in start()
  let version = 0;          // bumped on every markDirty()
  let gen = 0;              // bumped by start()/stop(); stale async continuations bail out
  let saveTimer = null;     // debounce
  let retryTimer = null;    // backoff retry after a failed save
  let retryDelay = retryBaseMs;
  let inFlight = null;      // Promise<boolean> of the running save loop
  let followUp = false;     // a save was requested while one was in flight
  let starting = null;      // { uid, promise } of the running start()
  const races = new Set();  // abort fns of pending withTimeout races (settled by stop())

  // ---- helpers ----
  function warn(...args) {
    try { logger && typeof logger.warn === 'function' && logger.warn('[SyncEngine]', ...args); } catch { /* ignore */ }
  }

  function setStatus(s) {
    if (s === status) return;
    status = s;
    try { onStatus(s); } catch (err) { warn('onStatus threw:', err); }
  }

  function readMeta() {
    let m = null;
    try { m = store.readMeta(); } catch (err) { warn('readMeta failed:', err); }
    return { uid: null, dirty: false, ...(m && typeof m === 'object' ? m : {}) };
  }

  function writeMeta(meta) {
    try { store.writeMeta(meta); } catch (err) { warn('writeMeta failed:', err); }
  }

  /** Call a port method, turning a synchronous throw into a rejection. */
  function call(fn) {
    try { return Promise.resolve(fn()); } catch (err) { return Promise.reject(err); }
  }

  /** Race `promise` against `ms`; rejects with a timeout error. Never leaves the timer armed. */
  function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, value) => {
        if (done) return;
        done = true;
        clearTimer(t);
        races.delete(abort);
        fn(value);
      };
      const abort = () => finish(reject, new Error(`${label || 'operation'} aborted by stop()`));
      const t = setTimer(() => finish(reject, new Error(`${label || 'operation'} timed out after ${ms}ms`)), ms);
      races.add(abort);
      promise.then((v) => finish(resolve, v), (e) => finish(reject, e));
    });
  }

  function cancelSaveTimer() {
    if (saveTimer !== null) { clearTimer(saveTimer); saveTimer = null; }
  }

  function cancelRetryTimer() {
    if (retryTimer !== null) { clearTimer(retryTimer); retryTimer = null; }
  }

  function cancelAllTimers() {
    cancelSaveTimer();
    cancelRetryTimer();
  }

  function scheduleRetry() {
    cancelRetryTimer();
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, retryMaxMs);
    retryTimer = setTimer(() => {
      retryTimer = null;
      requestSave();
    }, delay);
  }

  function armDebounce() {
    cancelSaveTimer();
    saveTimer = setTimer(() => {
      saveTimer = null;
      requestSave();
    }, debounceMs);
  }

  // ---- leaderboard ----
  async function pushLeaderboard(u, snapshot, myGen) {
    try {
      const stats = leaderboardStats(snapshot);
      const key = leaderboardKey(stats);
      const meta = readMeta();
      const fresh = now() - (Number(meta.leaderboardAt) || 0) < leaderboardHeartbeatMs;
      if (key === meta.leaderboardKey && fresh) return;
      await withTimeout(call(() => port.saveLeaderboard(u, stats)), saveTimeoutMs, 'saveLeaderboard');
      if (myGen !== gen) return;
      writeMeta({ ...readMeta(), leaderboardKey: key, leaderboardAt: now() });
    } catch (err) {
      warn('leaderboard update failed:', err && err.message ? err.message : err);
    }
  }

  // ---- save path ----
  /** One save attempt of the current local snapshot. Resolves true on success. Never rejects. */
  async function saveOnce(myGen) {
    const u = user;
    const uid = u.uid;
    const v = version;
    let snapshot;
    try {
      snapshot = normalizeSnapshot(store.getSnapshot());
    } catch (err) {
      warn('getSnapshot failed:', err);
      setStatus('error');
      scheduleRetry();
      return false;
    }
    setStatus('syncing');
    try {
      await withTimeout(call(() => port.save(uid, snapshot)), saveTimeoutMs, 'save');
    } catch (err) {
      if (myGen !== gen) return false;
      warn('save failed:', err && err.message ? err.message : err);
      setStatus('error');
      scheduleRetry();
      return false;
    }
    if (myGen !== gen) return false;
    retryDelay = retryBaseMs;
    cancelRetryTimer();
    if (version === v) {
      writeMeta({ ...readMeta(), dirty: false });
    } else if (saveTimer === null && !followUp) {
      // Edited during the save but no debounce armed (e.g. a backoff retry was pending).
      armDebounce();
    }
    await pushLeaderboard(u, snapshot, myGen);
    if (myGen !== gen) return false;
    setStatus('synced');
    return true;
  }

  /**
   * Start a save (or mark a follow-up if one is in flight). Resolves true when the
   * last attempt of the loop succeeded. Never rejects.
   */
  function requestSave() {
    if (!ready || !user) return Promise.resolve(false);
    if (inFlight) {
      followUp = true;
      return inFlight;
    }
    const myGen = gen;
    const p = (async () => {
      let ok = false;
      try {
        do {
          followUp = false;
          ok = await saveOnce(myGen);
        } while (ok && followUp && myGen === gen && ready);
      } catch (err) {
        warn('unexpected save error:', err);
        ok = false;
      } finally {
        if (myGen === gen && inFlight === p) inFlight = null;
      }
      return ok;
    })();
    inFlight = p;
    return p;
  }

  // ---- public API ----
  async function runStart(u, myGen) {
    setStatus('syncing');

    let cloud;
    try {
      cloud = await call(() => port.load(u.uid));
    } catch (err) {
      if (myGen !== gen) return { status: 'idle' };
      warn('load failed, staying offline:', err && err.message ? err.message : err);
      ready = false;
      setStatus('offline');
      return { status: 'offline' };
    }
    if (myGen !== gen) return { status: 'idle' };

    // Read local AFTER the await so edits made during load() are kept.
    const local = store.getSnapshot();
    const meta = readMeta();
    const isNew = cloud === null || cloud === undefined;

    let final;
    if (isNew) {
      final = local;
    } else if (meta.uid !== u.uid) {
      // Máy chỉ là bản sao của chính cloud (vd. mất meta nhưng dữ liệu y hệt): không cộng dồn
      // studyTime/completedTests lần nữa, nếu không các số này bị nhân đôi.
      final = store.hasGuestProgress(local) && !sameSnapshot(local, cloud)
        ? mergeGuestIntoCloud(local, cloud)
        : cloud;
    } else {
      final = meta.dirty ? mergeSameUser(local, cloud) : cloud;
    }
    final = normalizeSnapshot(final);

    if (!sameSnapshot(final, local)) store.applySnapshot(final);

    const needsSave = isNew || !sameSnapshot(final, cloud);
    // Written before any await: a tab closed mid-save must not re-merge guest data.
    const nextMeta = { ...meta, uid: u.uid, dirty: needsSave };
    if (meta.uid !== u.uid) {
      // Leaderboard bookkeeping belonged to another identity.
      delete nextMeta.leaderboardKey;
      delete nextMeta.leaderboardAt;
    }
    writeMeta(nextMeta);

    ready = true;

    if (needsSave) {
      const ok = await requestSave(); // includes leaderboard rule + status
      if (myGen !== gen) return { status: 'idle' };
      return { status: ok ? 'synced' : status, snapshot: final };
    }

    await pushLeaderboard(u, final, myGen);
    if (myGen !== gen) return { status: 'idle' };
    setStatus('synced');
    return { status: 'synced', snapshot: final };
  }

  function start(u, { force = false } = {}) {
    if (!u || !u.uid) return Promise.resolve({ status: 'offline' });
    if (starting && starting.uid === u.uid && !force) return starting.promise;

    gen += 1;
    const myGen = gen;
    cancelAllTimers();
    ready = false;
    inFlight = null;
    followUp = false;
    retryDelay = retryBaseMs;
    user = u;

    const promise = runStart(u, myGen).catch((err) => {
      warn('start failed:', err);
      if (myGen === gen) setStatus('error');
      return { status: myGen === gen ? status : 'idle' };
    }).finally(() => {
      if (starting && starting.promise === promise) starting = null;
    });
    starting = { uid: u.uid, promise };
    return promise;
  }

  function markDirty() {
    writeMeta({ ...readMeta(), dirty: true });
    version += 1;
    // While a backoff retry is pending, let it pick up the latest data instead of
    // hammering a failing backend on every edit.
    if (ready && user && retryTimer === null) armDebounce();
  }

  function flush({ timeoutMs = 4000 } = {}) {
    return new Promise((resolve) => {
      try {
        cancelSaveTimer();
        if (!ready || !user) { resolve(false); return; }
        const work = (async () => {
          if (inFlight) await inFlight;
          if (!ready || !user) return false;
          if (!readMeta().dirty) return true;
          return requestSave();
        })();
        withTimeout(work, timeoutMs, 'flush').then(
          (ok) => resolve(!!ok),
          (err) => { warn('flush:', err && err.message ? err.message : err); resolve(false); }
        );
      } catch (err) {
        warn('flush failed:', err);
        resolve(false);
      }
    });
  }

  function retry() {
    if (!user) return Promise.resolve(false);
    if (!ready) return start(user);
    if (readMeta().dirty) return flush();
    return Promise.resolve(true);
  }

  function stop() {
    gen += 1;
    cancelAllTimers();
    // Settle in-flight races now (their continuations see the new gen and bail out),
    // so no timeout timer outlives stop() and a pending flush() resolves false.
    for (const abort of [...races]) abort();
    ready = false;
    user = null;
    inFlight = null;
    followUp = false;
    starting = null;
    retryDelay = retryBaseMs;
    setStatus('idle');
  }

  function getStatus() {
    return status;
  }

  return { start, markDirty, flush, retry, stop, getStatus };
}
