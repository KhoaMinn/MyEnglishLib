import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createSyncEngine } from '../js/core/sync/engine.js';
import { normalizeSnapshot, leaderboardStats, leaderboardKey } from '../js/core/sync/merge.js';

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Let pending promise continuations run (setImmediate fires after the microtask queue drains). */
async function settle(rounds = 5) {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r));
}

/** Manual timer queue. Engine timers only fire when the test advances the clock. */
function createClock(startAt = 1_000_000) {
  let t = startAt;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: t + Math.max(0, Number(ms) || 0), fn, id });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    pending() { return timers.size; },
    delays() { return [...timers.values()].map((x) => x.at - t).sort((a, b) => a - b); },
    async advance(ms) {
      const target = t + ms;
      await settle();
      for (;;) {
        let next = null;
        for (const timer of timers.values()) {
          if (timer.at <= target && (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id))) next = timer;
        }
        if (!next) break;
        timers.delete(next.id);
        t = next.at;
        next.fn();
        await settle();
      }
      t = target;
      await settle();
    }
  };
}

/** In-memory Firestore stand-in. */
function createPort(initialDocs = {}) {
  const docs = new Map(Object.entries(initialDocs).map(([k, v]) => [k, clone(v)]));
  const calls = { load: [], save: [], saveLeaderboard: [] };
  const sw = {
    loadReject: false, loadDefer: false,
    saveReject: false, saveHang: false, saveDefer: false,
    lbReject: false
  };
  const deferredSaves = [];
  const deferredLoads = [];
  const port = {
    docs, calls, sw, deferredSaves, deferredLoads,
    load(uid) {
      calls.load.push(uid);
      if (sw.loadReject) return Promise.reject(new Error('network down'));
      const result = () => (docs.has(uid) ? clone(docs.get(uid)) : null);
      if (sw.loadDefer) {
        return new Promise((resolve, reject) => deferredLoads.push({ resolve: () => resolve(result()), reject }));
      }
      return Promise.resolve(result());
    },
    save(uid, snapshot) {
      calls.save.push({ uid, snapshot: clone(snapshot) });
      if (sw.saveHang) return new Promise(() => {});
      if (sw.saveReject) return Promise.reject(new Error('save failed'));
      if (sw.saveDefer) {
        return new Promise((resolve, reject) => deferredSaves.push({
          resolve: () => { docs.set(uid, clone(snapshot)); resolve(); },
          reject: () => reject(new Error('deferred save failed'))
        }));
      }
      docs.set(uid, clone(snapshot));
      return Promise.resolve();
    },
    saveLeaderboard(user, stats) {
      calls.saveLeaderboard.push({ user: clone(user), stats: clone(stats) });
      if (sw.lbReject) return Promise.reject(new Error('leaderboard down'));
      return Promise.resolve();
    }
  };
  return port;
}

/** In-memory localStorage stand-in. */
function createStore(snapshot = {}, meta = { uid: null, dirty: false }) {
  let data = normalizeSnapshot(snapshot);
  let m = clone(meta);
  const store = {
    applied: [],
    metaWrites: [],
    getSnapshot: () => clone(data),
    applySnapshot(s) { store.applied.push(clone(s)); data = clone(s); },
    hasGuestProgress: (s) => !!s && ((s.learned && s.learned.length > 0) || s.studyTime > 0 || s.completedTests > 0),
    readMeta: () => (m ? clone(m) : { uid: null, dirty: false }),
    writeMeta(x) { store.metaWrites.push(clone(x)); m = clone(x); },
    // test helpers
    get data() { return clone(data); },
    get meta() { return clone(m); },
    edit(fn) { const d = clone(data); fn(d); data = normalizeSnapshot(d); }
  };
  return store;
}

const silentLogger = { warn() {}, log() {}, error() {} };
const USER = { uid: 'u1', displayName: 'Khoa', photoURL: '' };

function setup({ docs = {}, local = {}, meta, ...opts } = {}) {
  const clock = createClock();
  const port = createPort(docs);
  const store = createStore(local, meta);
  const statuses = [];
  const engine = createSyncEngine({
    port, store,
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    logger: silentLogger,
    onStatus: (s) => statuses.push(s),
    ...opts
  });
  return { clock, port, store, engine, statuses };
}

/** Make a local edit the way storage.js would: write, then markDirty(). */
function edit(store, engine, fn) {
  store.edit(fn);
  engine.markDirty();
}

// ---------------------------------------------------------------------------
// start()
// ---------------------------------------------------------------------------

test('brand-new account (load -> null) pushes local and marks meta clean', async () => {
  const { port, store, engine } = setup({ local: { learned: [1, 2], studyTime: 30 } });
  const res = await engine.start(USER);

  assert.equal(res.status, 'synced');
  assert.equal(engine.getStatus(), 'synced');
  assert.equal(port.calls.save.length, 1);
  assert.equal(port.calls.save[0].uid, 'u1');
  assert.deepEqual(port.calls.save[0].snapshot.learned, [1, 2]);
  assert.equal(port.docs.get('u1').studyTime, 30);
  assert.equal(store.meta.uid, 'u1');
  assert.equal(store.meta.dirty, false);
});

test('brand-new account with empty local still creates the cloud doc', async () => {
  const { port, store, engine } = setup();
  await engine.start(USER);
  assert.equal(port.calls.save.length, 1);
  assert.equal(store.meta.dirty, false);
});

test('same uid, not dirty -> cloud wins, local overwritten, no save', async () => {
  const cloud = { learned: [5, 6, 7], studyTime: 500, favorites: [5] };
  const { port, store, engine } = setup({
    docs: { u1: cloud },
    local: { learned: [1], studyTime: 10 },
    meta: { uid: 'u1', dirty: false }
  });
  const res = await engine.start(USER);

  assert.equal(res.status, 'synced');
  assert.equal(port.calls.save.length, 0);
  assert.deepEqual(store.data.learned, [5, 6, 7]);
  assert.equal(store.data.studyTime, 500);
  assert.deepEqual(res.snapshot, normalizeSnapshot(cloud));
  assert.equal(store.meta.dirty, false);
});

test('same uid, identical data -> applySnapshot not called', async () => {
  const cloud = { learned: [1, 2], studyTime: 60 };
  const { port, store, engine } = setup({ docs: { u1: cloud }, local: cloud, meta: { uid: 'u1', dirty: false } });
  await engine.start(USER);
  assert.equal(store.applied.length, 0);
  assert.equal(port.calls.save.length, 0);
});

test('same uid, dirty -> mergeSameUser result applied AND saved', async () => {
  const { port, store, engine } = setup({
    docs: { u1: { learned: [1, 2], studyTime: 100, completedTests: 3 } },
    local: { learned: [2, 3], studyTime: 80, completedTests: 5 },
    meta: { uid: 'u1', dirty: true }
  });
  await engine.start(USER);

  // union learned, max studyTime / completedTests (NOT sums)
  assert.deepEqual([...store.data.learned].sort(), [1, 2, 3]);
  assert.equal(store.data.studyTime, 100);
  assert.equal(store.data.completedTests, 5);
  assert.equal(port.calls.save.length, 1);
  assert.deepEqual([...port.docs.get('u1').learned].sort(), [1, 2, 3]);
  assert.equal(store.meta.dirty, false);
});

test('guest login with guest progress -> mergeGuestIntoCloud; uid written before save settles; crash does not double-count', async () => {
  const { port, store, engine } = setup({
    docs: { u1: { learned: [1], studyTime: 50, completedTests: 2 } },
    local: { learned: [9], studyTime: 100, completedTests: 1 },
    meta: { uid: null, dirty: true }
  });
  port.sw.saveHang = true; // the tab will be "closed" before the save lands

  const startPromise = engine.start(USER);
  await settle();

  // merge applied (sums for guest merge)
  assert.equal(store.data.studyTime, 150);
  assert.equal(store.data.completedTests, 3);
  assert.deepEqual([...store.data.learned].sort(), [1, 9]);
  // save issued but not settled, meta already claims the account
  assert.equal(port.calls.save.length, 1);
  assert.equal(store.meta.uid, 'u1');
  assert.equal(store.meta.dirty, true);

  // "crash": abandon the engine, open a new page with the same store/port
  engine.stop();
  await startPromise; // resolves (aborted) rather than hanging
  port.sw.saveHang = false;
  const clock2 = createClock();
  const engine2 = createSyncEngine({
    port, store, logger: silentLogger,
    now: clock2.now, setTimer: clock2.setTimer, clearTimer: clock2.clearTimer
  });
  const res = await engine2.start(USER);

  assert.equal(res.status, 'synced');
  assert.equal(store.data.studyTime, 150, 'studyTime must not be guest-merged twice');
  assert.equal(store.data.completedTests, 3);
  assert.equal(port.docs.get('u1').studyTime, 150);
  assert.equal(store.meta.dirty, false);
});

test('guest login without guest progress -> cloud taken as-is, no save', async () => {
  const { port, store, engine } = setup({
    docs: { u1: { learned: [1, 2], studyTime: 50 } },
    local: {},
    meta: { uid: null, dirty: false }
  });
  await engine.start(USER);
  assert.deepEqual(store.data.learned, [1, 2]);
  assert.equal(port.calls.save.length, 0);
  assert.equal(store.meta.uid, 'u1');
});

test('local edit made while load() is pending survives', async () => {
  const { port, store, engine } = setup({
    docs: { u1: { learned: [1], studyTime: 100 } },
    local: { learned: [1], studyTime: 100 },
    meta: { uid: 'u1', dirty: false }
  });
  port.sw.loadDefer = true;
  const p = engine.start(USER);
  await settle();
  assert.equal(engine.getStatus(), 'syncing');

  edit(store, engine, (d) => { d.learned.push(42); d.studyTime = 115; });
  port.deferredLoads[0].resolve();
  await p;

  assert.ok(store.data.learned.includes(42), 'edit made during load must not be overwritten');
  assert.equal(store.data.studyTime, 115);
  assert.equal(port.calls.save.length, 1);
  assert.ok(port.docs.get('u1').learned.includes(42));
  assert.equal(store.meta.dirty, false);
});

test('concurrent start() for the same user shares one load unless force', async () => {
  const { port, engine } = setup({ docs: { u1: { learned: [1] } }, meta: { uid: 'u1', dirty: false } });
  port.sw.loadDefer = true;
  const a = engine.start(USER);
  const b = engine.start(USER);
  assert.equal(a, b);
  await settle();
  assert.equal(port.calls.load.length, 1);
  const c = engine.start(USER, { force: true });
  assert.notEqual(c, a);
  await settle();
  assert.equal(port.calls.load.length, 2);
  port.deferredLoads[0].resolve(); // superseded load: ignored
  port.deferredLoads[1].resolve();
  assert.equal((await a).status, 'idle');
  assert.equal((await c).status, 'synced');
});

// ---------------------------------------------------------------------------
// offline / load failure
// ---------------------------------------------------------------------------

test('load rejects -> offline, never saves, markDirty does not save; retry() recovers', async () => {
  const { clock, port, store, engine, statuses } = setup({
    docs: { u1: { learned: [1, 2, 3], studyTime: 300 } },
    local: { learned: [7], studyTime: 5 },
    meta: { uid: 'u1', dirty: true }
  });
  port.sw.loadReject = true;
  const res = await engine.start(USER);

  assert.deepEqual(res, { status: 'offline' });
  assert.equal(engine.getStatus(), 'offline');
  assert.deepEqual(statuses, ['syncing', 'offline']);
  assert.deepEqual(store.data.learned, [7], 'local untouched');

  edit(store, engine, (d) => { d.learned.push(8); });
  await clock.advance(120_000);
  assert.equal(port.calls.save.length, 0, 'must never push local over cloud after a failed load');
  assert.equal(clock.pending(), 0);
  assert.equal(store.meta.dirty, true);
  assert.equal(await engine.flush(), false, 'flush while not ready resolves false');
  assert.equal(port.calls.save.length, 0);

  port.sw.loadReject = false;
  const res2 = await engine.retry();
  assert.equal(res2.status, 'synced');
  assert.equal(engine.getStatus(), 'synced');
  // dirty same-user merge: union learned, max studyTime
  assert.deepEqual([...store.data.learned].sort((a, b) => a - b), [1, 2, 3, 7, 8]);
  assert.equal(store.data.studyTime, 300);
  assert.equal(port.calls.save.length, 1);
  assert.equal(store.meta.dirty, false);
});

// ---------------------------------------------------------------------------
// debounced saves
// ---------------------------------------------------------------------------

async function readyEngine(extra = {}) {
  const ctx = setup({
    docs: { u1: { learned: [1], studyTime: 10 } },
    local: { learned: [1], studyTime: 10 },
    meta: { uid: 'u1', dirty: false },
    ...extra
  });
  await ctx.engine.start(USER);
  ctx.port.calls.save.length = 0;
  ctx.port.calls.saveLeaderboard.length = 0;
  return ctx;
}

test('markDirty debounce: several calls -> one save after debounceMs', async () => {
  const { clock, port, store, engine } = await readyEngine();
  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1000);
  edit(store, engine, (d) => d.learned.push(3));
  await clock.advance(1000);
  edit(store, engine, (d) => d.learned.push(4));
  await clock.advance(1499);
  assert.equal(port.calls.save.length, 0, 'not before debounceMs of quiet');
  assert.equal(store.meta.dirty, true);

  await clock.advance(1);
  assert.equal(port.calls.save.length, 1);
  assert.deepEqual(port.calls.save[0].snapshot.learned, [1, 2, 3, 4]);
  assert.equal(store.meta.dirty, false);
  assert.equal(engine.getStatus(), 'synced');
  await clock.advance(60_000);
  assert.equal(port.calls.save.length, 1);
});

test('markDirty during an in-flight save -> exactly one follow-up save; dirty cleared only when version unchanged', async () => {
  const { clock, port, store, engine } = await readyEngine();
  port.sw.saveDefer = true;

  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 1);
  assert.equal(engine.getStatus(), 'syncing');

  // edits while the save is in flight, debounce fires while still in flight
  edit(store, engine, (d) => d.learned.push(3));
  edit(store, engine, (d) => d.learned.push(4));
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 1, 'only one save in flight');

  port.deferredSaves[0].resolve();
  await settle();
  assert.equal(store.meta.dirty, true, 'version moved during save -> stay dirty');
  assert.equal(port.calls.save.length, 2, 'one follow-up save');
  assert.deepEqual(port.calls.save[1].snapshot.learned, [1, 2, 3, 4]);

  port.deferredSaves[1].resolve();
  await settle();
  await clock.advance(60_000);
  assert.equal(port.calls.save.length, 2, 'exactly one follow-up');
  assert.equal(store.meta.dirty, false);
  assert.deepEqual(port.docs.get('u1').learned, [1, 2, 3, 4]);
});

test('markDirty during in-flight save, save settles before debounce -> one follow-up via debounce', async () => {
  const { clock, port, store, engine } = await readyEngine();
  port.sw.saveDefer = true;
  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1500);
  edit(store, engine, (d) => d.learned.push(3));
  port.deferredSaves[0].resolve();
  await settle();
  assert.equal(port.calls.save.length, 1);
  assert.equal(store.meta.dirty, true);
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 2);
  port.deferredSaves[1].resolve();
  await clock.advance(60_000);
  assert.equal(port.calls.save.length, 2);
  assert.equal(store.meta.dirty, false);
});

// ---------------------------------------------------------------------------
// failures, retry, timeout
// ---------------------------------------------------------------------------

test('save failure -> status error, retry with backoff 10s, 20s, 40s, 60s, 60s; success resets backoff', async () => {
  const { clock, port, store, engine, statuses } = await readyEngine();
  port.sw.saveReject = true;

  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 1);
  assert.equal(engine.getStatus(), 'error');
  assert.equal(store.meta.dirty, true);
  assert.ok(statuses.includes('error'));

  const expected = [10_000, 20_000, 40_000, 60_000, 60_000];
  for (let i = 0; i < expected.length; i++) {
    const n = port.calls.save.length;
    await clock.advance(expected[i] - 1);
    assert.equal(port.calls.save.length, n, `retry #${i + 1} not before ${expected[i]}ms`);
    await clock.advance(1);
    assert.equal(port.calls.save.length, n + 1, `retry #${i + 1} at ${expected[i]}ms`);
  }

  // edits during backoff don't bypass it
  const n = port.calls.save.length;
  edit(store, engine, (d) => d.learned.push(3));
  await clock.advance(1500);
  assert.equal(port.calls.save.length, n);

  port.sw.saveReject = false;
  await clock.advance(60_000);
  assert.equal(port.calls.save.length, n + 1);
  assert.equal(engine.getStatus(), 'synced');
  assert.equal(store.meta.dirty, false);
  assert.deepEqual(port.docs.get('u1').learned, [1, 2, 3]);
  assert.equal(clock.pending(), 0);

  // backoff reset: next failure retries after 10s again
  port.sw.saveReject = true;
  edit(store, engine, (d) => d.learned.push(4));
  await clock.advance(1500);
  assert.equal(engine.getStatus(), 'error');
  assert.deepEqual(clock.delays(), [10_000]);
});

test('save hangs -> treated as failure after saveTimeoutMs', async () => {
  const { clock, port, store, engine } = await readyEngine();
  port.sw.saveHang = true;
  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 1);
  assert.equal(engine.getStatus(), 'syncing');

  await clock.advance(14_999);
  assert.equal(engine.getStatus(), 'syncing');
  await clock.advance(1);
  assert.equal(engine.getStatus(), 'error');
  assert.equal(store.meta.dirty, true);

  port.sw.saveHang = false;
  await clock.advance(10_000);
  assert.equal(port.calls.save.length, 2);
  assert.equal(engine.getStatus(), 'synced');
  assert.equal(store.meta.dirty, false);
});

test('start(): failing initial save returns error status, keeps dirty, schedules retry', async () => {
  const { clock, port, store, engine } = setup({ local: { learned: [1] } });
  port.sw.saveReject = true;
  const res = await engine.start(USER);
  assert.equal(res.status, 'error');
  assert.equal(engine.getStatus(), 'error');
  assert.equal(store.meta.uid, 'u1');
  assert.equal(store.meta.dirty, true);
  port.sw.saveReject = false;
  await clock.advance(10_000);
  assert.equal(engine.getStatus(), 'synced');
  assert.equal(store.meta.dirty, false);
  assert.deepEqual(port.docs.get('u1').learned, [1]);
});

// ---------------------------------------------------------------------------
// flush()
// ---------------------------------------------------------------------------

test('flush(): nothing to do -> true without saving', async () => {
  const { port, engine } = await readyEngine();
  assert.equal(await engine.flush(), true);
  assert.equal(port.calls.save.length, 0);
});

test('flush(): saves immediately, resolves true, cancels the pending debounce', async () => {
  const { clock, port, store, engine } = await readyEngine();
  edit(store, engine, (d) => d.learned.push(2));
  assert.equal(clock.pending(), 1);
  assert.equal(await engine.flush(), true);
  assert.equal(port.calls.save.length, 1);
  assert.deepEqual(port.docs.get('u1').learned, [1, 2]);
  assert.equal(store.meta.dirty, false);
  await clock.advance(60_000);
  assert.equal(port.calls.save.length, 1, 'debounce was cancelled');
});

test('flush(): resolves false on timeout, never rejects', async () => {
  const { clock, port, store, engine } = await readyEngine();
  port.sw.saveHang = true;
  edit(store, engine, (d) => d.learned.push(2));
  let result = 'pending';
  engine.flush({ timeoutMs: 4000 }).then((v) => { result = v; }, () => { result = 'rejected'; });
  await clock.advance(3999);
  assert.equal(result, 'pending');
  await clock.advance(1);
  assert.equal(result, false);
  assert.equal(store.meta.dirty, true);
});

test('flush(): resolves false on save error', async () => {
  const { port, store, engine } = await readyEngine();
  port.sw.saveReject = true;
  edit(store, engine, (d) => d.learned.push(2));
  assert.equal(await engine.flush(), false);
  assert.equal(engine.getStatus(), 'error');
});

test('flush(): waits for an in-flight save and saves the newer edit', async () => {
  const { clock, port, store, engine } = await readyEngine();
  port.sw.saveDefer = true;
  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1500);
  edit(store, engine, (d) => d.learned.push(3));
  const f = engine.flush();
  port.deferredSaves[0].resolve();
  await settle();
  assert.equal(port.calls.save.length, 2);
  port.deferredSaves[1].resolve();
  assert.equal(await f, true);
  assert.deepEqual(port.docs.get('u1').learned, [1, 2, 3]);
  assert.equal(store.meta.dirty, false);
});

test('flush() before start / after stop resolves false', async () => {
  const { engine } = setup();
  assert.equal(await engine.flush(), false);
});

// ---------------------------------------------------------------------------
// leaderboard
// ---------------------------------------------------------------------------

test('leaderboard: pushed on first sync (even without a save), meta records key', async () => {
  const cloud = { learned: [1, 2], studyTime: 10 };
  const { port, store, engine, clock } = setup({ docs: { u1: cloud }, local: cloud, meta: { uid: 'u1', dirty: false } });
  await engine.start(USER);
  assert.equal(port.calls.save.length, 0);
  assert.equal(port.calls.saveLeaderboard.length, 1);
  assert.deepEqual(port.calls.saveLeaderboard[0].user, USER);
  assert.deepEqual(port.calls.saveLeaderboard[0].stats, leaderboardStats(cloud));
  assert.equal(store.meta.leaderboardKey, leaderboardKey(leaderboardStats(cloud)));
  assert.equal(store.meta.leaderboardAt, clock.now());
});

test('leaderboard: not re-pushed within the 5-min studyTime bucket; re-pushed on count change and after heartbeat', async () => {
  const { clock, port, store, engine } = await readyEngine(); // studyTime 10, already pushed during start
  assert.ok(store.meta.leaderboardKey);

  edit(store, engine, (d) => { d.studyTime = 200; }); // same bucket (0..299)
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 1);
  assert.equal(port.calls.saveLeaderboard.length, 0);

  edit(store, engine, (d) => { d.learned.push(2); }); // learnedCount changes
  await clock.advance(1500);
  assert.equal(port.calls.save.length, 2);
  assert.equal(port.calls.saveLeaderboard.length, 1);
  assert.equal(port.calls.saveLeaderboard[0].stats.learnedCount, 2);

  edit(store, engine, (d) => { d.studyTime = 310; }); // crosses into bucket 1
  await clock.advance(1500);
  assert.equal(port.calls.saveLeaderboard.length, 2);

  edit(store, engine, (d) => { d.studyTime = 320; }); // same bucket, heartbeat not due
  await clock.advance(1500);
  assert.equal(port.calls.saveLeaderboard.length, 2);

  await clock.advance(10 * 60 * 1000); // heartbeat elapsed
  edit(store, engine, (d) => { d.studyTime = 330; });
  await clock.advance(1500);
  assert.equal(port.calls.saveLeaderboard.length, 3);
});

test('leaderboard failure does not fail the save and is retried on the next save', async () => {
  const { clock, port, store, engine } = setup({ local: { learned: [1] } });
  port.sw.lbReject = true;
  const res = await engine.start(USER);
  assert.equal(res.status, 'synced');
  assert.equal(port.calls.save.length, 1);
  assert.equal(port.calls.saveLeaderboard.length, 1);
  assert.equal(store.meta.dirty, false);
  assert.equal(store.meta.leaderboardKey, undefined);
  assert.equal(clock.pending(), 0, 'no retry scheduled for a leaderboard failure');

  port.sw.lbReject = false;
  edit(store, engine, (d) => { d.studyTime = 5; });
  await clock.advance(1500);
  assert.equal(port.calls.saveLeaderboard.length, 2);
  assert.ok(store.meta.leaderboardKey);
});

test('leaderboard bookkeeping from another account is not reused', async () => {
  const local = { learned: [1] };
  const key = leaderboardKey(leaderboardStats(local));
  const { port, engine } = setup({
    docs: { u1: local }, local,
    meta: { uid: 'someoneElse', dirty: false, leaderboardKey: key, leaderboardAt: 1_000_000 }
  });
  await engine.start(USER);
  assert.equal(port.calls.saveLeaderboard.length, 1);
});

// ---------------------------------------------------------------------------
// stop()
// ---------------------------------------------------------------------------

test('stop() cancels debounce and retry timers and forgets the user', async () => {
  const { clock, port, store, engine, statuses } = await readyEngine();
  edit(store, engine, (d) => d.learned.push(2));
  assert.equal(clock.pending(), 1);
  engine.stop();
  assert.equal(clock.pending(), 0);
  assert.equal(engine.getStatus(), 'idle');
  assert.equal(statuses.at(-1), 'idle');
  await clock.advance(120_000);
  assert.equal(port.calls.save.length, 0);

  // markDirty after stop only flags meta
  edit(store, engine, (d) => d.learned.push(3));
  assert.equal(clock.pending(), 0);
  assert.equal(await engine.retry(), false);
});

test('stop() cancels a pending retry and settles in-flight timeouts', async () => {
  const { clock, port, store, engine } = await readyEngine();
  port.sw.saveReject = true;
  edit(store, engine, (d) => d.learned.push(2));
  await clock.advance(1500);
  assert.equal(clock.pending(), 1); // retry timer
  engine.stop();
  assert.equal(clock.pending(), 0);

  const ctx = await readyEngine();
  ctx.port.sw.saveHang = true;
  edit(ctx.store, ctx.engine, (d) => d.learned.push(2));
  await ctx.clock.advance(1500);
  const f = ctx.engine.flush();
  assert.ok(ctx.clock.pending() > 0);
  ctx.engine.stop();
  assert.equal(ctx.clock.pending(), 0);
  assert.equal(await f, false);
});

test('stop() during load: late load result does not touch the store', async () => {
  const { port, store, engine } = setup({ docs: { u1: { learned: [5, 6] } }, local: { learned: [1] }, meta: { uid: 'u1', dirty: false } });
  port.sw.loadDefer = true;
  const p = engine.start(USER);
  await settle();
  engine.stop();
  port.deferredLoads[0].resolve();
  await p;
  assert.deepEqual(store.data.learned, [1]);
  assert.equal(store.applied.length, 0);
  assert.equal(port.calls.save.length, 0);
});

// ---------------------------------------------------------------------------
// robustness
// ---------------------------------------------------------------------------

test('port methods that throw synchronously do not escape', async () => {
  const { port, engine } = setup();
  port.load = () => { throw new Error('boom'); };
  const res = await engine.start(USER);
  assert.equal(res.status, 'offline');
});

test('statuses: syncing -> synced on a normal start', async () => {
  const { engine, statuses } = setup({ local: { learned: [1] } });
  await engine.start(USER);
  assert.deepEqual(statuses, ['syncing', 'synced']);
});
