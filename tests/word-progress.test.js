import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  DAY_MS,
  WORD_STATUS,
  INTERVAL_DAYS,
  MAX_BOX,
  MASTERED_BOX,
  RESOLVE_STREAK,
  CHECKPOINT_PASS_PERCENT,
  TOTAL_STAGES
} from '../js/core/progress/policy.js';
import {
  emptyRecord,
  applyOutcome,
  isLearnedRecord,
  isMistakeActive,
  isDue,
  overdueMs,
  createWordProgress
} from '../js/core/progress/word-progress.js';

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const T0 = 1_700_000_000_000;

/** In-memory adapter that stores JSON-cloned data (like localStorage) and counts calls. */
function createMemoryAdapter({ progress = {}, learned = [] } = {}) {
  const state = { progress: clone(progress), learned: clone(learned) };
  const calls = { readProgress: 0, writeProgress: 0, readLearnedList: 0, writeLearnedList: 0 };
  return {
    state,
    calls,
    readProgress() { calls.readProgress++; return clone(state.progress); },
    writeProgress(map) { calls.writeProgress++; state.progress = clone(map); },
    readLearnedList() { calls.readLearnedList++; return clone(state.learned); },
    writeLearnedList(ids) { calls.writeLearnedList++; state.learned = clone(ids); }
  };
}

function createClock(start = T0) {
  let t = start;
  return {
    now: () => t,
    set(v) { t = v; },
    advance(ms) { t += ms; }
  };
}

function setup(data) {
  const adapter = createMemoryAdapter(data);
  const clock = createClock();
  const wp = createWordProgress({ adapter, now: clock.now });
  return { adapter, clock, wp };
}

const rec = (fields) => ({ ...emptyRecord(), ...fields });

// ---------------------------------------------------------------------------
// policy.js
// ---------------------------------------------------------------------------

test('policy constants', () => {
  assert.equal(DAY_MS, 86_400_000);
  assert.deepEqual({ ...WORD_STATUS }, { NEW: 'new', LEARNING: 'learning', REVIEW: 'review', MASTERED: 'mastered' });
  assert.deepEqual({ ...INTERVAL_DAYS }, { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 });
  assert.ok(Object.isFrozen(WORD_STATUS));
  assert.ok(Object.isFrozen(INTERVAL_DAYS));
  assert.equal(MAX_BOX, 5);
  assert.equal(MASTERED_BOX, 4);
  assert.equal(RESOLVE_STREAK, 3);
  assert.equal(CHECKPOINT_PASS_PERCENT, 80);
  assert.equal(TOTAL_STAGES, 10);
});

// ---------------------------------------------------------------------------
// applyOutcome
// ---------------------------------------------------------------------------

describe('applyOutcome', () => {
  test('emptyRecord shape, fresh object each call', () => {
    assert.deepEqual(emptyRecord(), {
      status: 'new', box: 0, dueAt: null, correctCount: 0, wrongCount: 0, consecutiveCorrect: 0,
      lastReviewedAt: null, lastWrongAt: null, firstLearnedAt: null, resolvedManually: false
    });
    assert.notEqual(emptyRecord(), emptyRecord());
  });

  test('view on new word → learning box 1, due in 1 day', () => {
    const r = applyOutcome(null, 'view', T0);
    assert.deepEqual(r, rec({
      status: 'learning', box: 1, dueAt: T0 + DAY_MS, firstLearnedAt: T0, lastReviewedAt: T0
    }));
  });

  test('view on learned word only touches lastReviewedAt', () => {
    const before = rec({ status: 'review', box: 3, dueAt: T0 + 5, correctCount: 4, firstLearnedAt: 1, lastReviewedAt: 2 });
    const r = applyOutcome(before, 'view', T0);
    assert.deepEqual(r, { ...before, lastReviewedAt: T0 });
  });

  test('correct on new word → learning box 1, due in 1 day', () => {
    const r = applyOutcome(undefined, 'correct', T0);
    assert.deepEqual(r, rec({
      status: 'learning', box: 1, dueAt: T0 + DAY_MS, correctCount: 1, consecutiveCorrect: 1,
      lastReviewedAt: T0, firstLearnedAt: T0
    }));
  });

  test('early correct (not yet due) does NOT promote', () => {
    const learned = applyOutcome(null, 'correct', T0);
    const again = applyOutcome(learned, 'correct', T0 + 1000);
    assert.equal(again.box, 1);
    assert.equal(again.status, 'learning');
    assert.equal(again.dueAt, learned.dueAt);
    assert.equal(again.correctCount, 2);
    assert.equal(again.consecutiveCorrect, 2);
    assert.equal(again.lastReviewedAt, T0 + 1000);
    assert.equal(again.firstLearnedAt, T0);

    // Cramming 10 times in one session never reaches mastered.
    let r = learned;
    for (let i = 1; i <= 10; i++) r = applyOutcome(r, 'correct', T0 + i * 1000);
    assert.equal(r.box, 1);
    assert.equal(r.status, 'learning');
  });

  test('due correct promotes 1→2→3→4 (mastered)→5 and caps at MAX_BOX', () => {
    let t = T0;
    let r = applyOutcome(null, 'correct', t); // box 1
    const expected = [
      [2, 'review'], [3, 'review'], [4, 'mastered'], [5, 'mastered'], [5, 'mastered']
    ];
    for (const [box, status] of expected) {
      t = r.dueAt; // exactly due (now >= dueAt)
      r = applyOutcome(r, 'correct', t);
      assert.equal(r.box, box);
      assert.equal(r.status, status);
      assert.equal(r.dueAt, t + INTERVAL_DAYS[box] * DAY_MS);
    }
  });

  test('correct on learned record with dueAt null counts as due', () => {
    const r = applyOutcome(rec({ status: 'learning', box: 1, dueAt: null }), 'correct', T0);
    assert.equal(r.box, 2);
    assert.equal(r.status, 'review');
    assert.equal(r.dueAt, T0 + 3 * DAY_MS);
  });

  test('correct with box 0 but non-new status promotes from (box||1)', () => {
    const r = applyOutcome({ status: 'learning', box: 0 }, 'correct', T0);
    assert.equal(r.box, 2);
  });

  test('correct keeps existing firstLearnedAt', () => {
    const r = applyOutcome(rec({ status: 'review', box: 2, dueAt: T0, firstLearnedAt: 42 }), 'correct', T0);
    assert.equal(r.firstLearnedAt, 42);
  });

  test('wrong resets to learning box 1 and breaks streak', () => {
    const before = rec({
      status: 'mastered', box: 5, dueAt: T0 + 30 * DAY_MS, correctCount: 9, wrongCount: 1,
      consecutiveCorrect: 6, firstLearnedAt: 7, lastReviewedAt: 8
    });
    const r = applyOutcome(before, 'wrong', T0);
    assert.deepEqual(r, {
      ...before,
      status: 'learning', box: 1, dueAt: T0 + DAY_MS, wrongCount: 2, consecutiveCorrect: 0,
      lastWrongAt: T0, lastReviewedAt: T0
    });
  });

  test('wrong on new word sets firstLearnedAt', () => {
    const r = applyOutcome(null, 'wrong', T0);
    assert.equal(r.firstLearnedAt, T0);
    assert.equal(r.status, 'learning');
    assert.equal(r.wrongCount, 1);
  });

  test('unknown outcome → normalized copy, unchanged', () => {
    const partial = { status: 'review', box: 2, extra: 'keep' };
    const r = applyOutcome(partial, 'bogus', T0);
    assert.deepEqual(r, { ...emptyRecord(), status: 'review', box: 2, extra: 'keep' });
    assert.notEqual(r, partial);
  });

  test('partial record fills missing fields from emptyRecord', () => {
    const r = applyOutcome({ status: 'learning', box: 1, dueAt: T0 + DAY_MS }, 'view', T0);
    assert.equal(r.correctCount, 0);
    assert.equal(r.wrongCount, 0);
    assert.equal(r.resolvedManually, false);
    assert.equal(r.lastReviewedAt, T0);
  });

  test('never mutates input', () => {
    const input = rec({ status: 'review', box: 2, dueAt: T0 - 1, correctCount: 3 });
    const frozen = Object.freeze({ ...input });
    for (const o of ['view', 'correct', 'wrong', 'x']) {
      assert.doesNotThrow(() => applyOutcome(frozen, o, T0));
    }
    assert.deepEqual(frozen, input);
  });
});

// ---------------------------------------------------------------------------
// Predicates
// ---------------------------------------------------------------------------

describe('predicates', () => {
  test('isLearnedRecord', () => {
    assert.equal(isLearnedRecord(null), false);
    assert.equal(isLearnedRecord({}), false);
    assert.equal(isLearnedRecord({ status: 'new' }), false);
    assert.equal(isLearnedRecord({ status: 'learning' }), true);
    assert.equal(isLearnedRecord({ status: 'mastered' }), true);
  });

  test('isMistakeActive uses RESOLVE_STREAK', () => {
    assert.equal(isMistakeActive({ wrongCount: 0, consecutiveCorrect: 0 }), false);
    assert.equal(isMistakeActive({ wrongCount: 1, consecutiveCorrect: RESOLVE_STREAK - 1 }), true);
    assert.equal(isMistakeActive({ wrongCount: 1, consecutiveCorrect: RESOLVE_STREAK }), false);
    assert.equal(isMistakeActive({ wrongCount: 2 }), true);
  });

  test('isDue / overdueMs', () => {
    assert.equal(isDue({ status: 'new', dueAt: T0 - 1 }, T0), false);
    assert.equal(isDue({ status: 'learning', dueAt: T0 }, T0), true);
    assert.equal(isDue({ status: 'learning', dueAt: T0 + 1 }, T0), false);
    // no dueAt → fall back to lastReviewedAt + 1 day
    assert.equal(isDue({ status: 'review', dueAt: null, lastReviewedAt: T0 - DAY_MS }, T0), true);
    assert.equal(isDue({ status: 'review', dueAt: null, lastReviewedAt: T0 - DAY_MS + 1 }, T0), false);
    assert.equal(isDue({ status: 'review', dueAt: null, lastReviewedAt: null }, T0), false);

    assert.equal(overdueMs({ dueAt: T0 - 500 }, T0), 500);
    assert.equal(overdueMs({ dueAt: null, lastReviewedAt: T0 - 700 }, T0), 700);
    assert.equal(overdueMs({}, T0), 0);
  });
});

// ---------------------------------------------------------------------------
// createWordProgress
// ---------------------------------------------------------------------------

describe('createWordProgress: learned set', () => {
  test('learned = union(legacy list, non-new records)', () => {
    const { wp } = setup({
      learned: [1, '2', 2],
      progress: {
        2: rec({ status: 'learning' }),
        3: rec({ status: 'review' }),
        4: rec({ status: 'new' })
      }
    });
    assert.equal(wp.isLearned(1), true);
    assert.equal(wp.isLearned('2'), true);
    assert.equal(wp.isLearned(3), true);
    assert.equal(wp.isLearned(4), false);
    assert.equal(wp.isLearned(5), false);
    assert.deepEqual(wp.learnedIds().sort((a, b) => a - b), [1, 2, 3]);
    assert.ok(wp.learnedIds().every((id) => typeof id === 'number'));
    assert.equal(wp.learnedCount(), 3);
  });
});

describe('createWordProgress: record()', () => {
  test('writes through, reports newlyLearned, appends legacy list', () => {
    const { wp, adapter, clock } = setup();
    const first = wp.record('7', 'view');
    assert.equal(first.newlyLearned, true);
    assert.equal(first.record.status, 'learning');
    assert.deepEqual(adapter.state.progress, { 7: first.record });
    assert.deepEqual(adapter.state.learned, [7]);
    assert.equal(adapter.calls.writeProgress, 1);
    assert.equal(adapter.calls.writeLearnedList, 1);
    assert.equal(wp.isLearned(7), true);

    clock.advance(1000);
    const second = wp.record(7, 'correct');
    assert.equal(second.newlyLearned, false);
    assert.equal(second.record.box, 1); // early correct does not promote
    assert.equal(adapter.calls.writeProgress, 2);
    assert.equal(adapter.calls.writeLearnedList, 1); // already in legacy list
    assert.deepEqual(adapter.state.progress[7], second.record);
  });

  test('correct appends to legacy list; wrong does not', () => {
    const { wp, adapter } = setup({ learned: [1] });
    wp.record(2, 'correct');
    assert.deepEqual(adapter.state.learned, [1, 2]);
    const w = wp.record(3, 'wrong');
    assert.equal(w.newlyLearned, true); // status learning → learned
    assert.deepEqual(adapter.state.learned, [1, 2]);
    assert.equal(adapter.calls.writeLearnedList, 1);
    assert.equal(wp.isLearned(3), true);
  });

  test('newlyLearned false when already in legacy list only', () => {
    const { wp, adapter } = setup({ learned: [9] });
    const r = wp.record(9, 'view');
    assert.equal(r.newlyLearned, false);
    assert.equal(adapter.calls.writeLearnedList, 0);
  });

  test('uses injected now', () => {
    const { wp, clock } = setup();
    clock.set(T0 + 123);
    const { record } = wp.record(1, 'view');
    assert.equal(record.lastReviewedAt, T0 + 123);
    assert.equal(record.dueAt, T0 + 123 + DAY_MS);
  });

  test('full SRS path through the store', () => {
    const { wp, clock } = setup();
    wp.record(1, 'correct');
    for (const box of [2, 3, 4, 5, 5]) {
      clock.set(wp.get(1).dueAt);
      assert.equal(wp.record(1, 'correct').record.box, box);
    }
    assert.equal(wp.get(1).status, 'mastered');
    assert.equal(wp.record(1, 'wrong').record.box, 1);
  });

  test('keeps other records intact when writing', () => {
    const { wp, adapter } = setup({ progress: { 5: rec({ status: 'review', box: 2, extra: 1 }) } });
    wp.record(6, 'view');
    assert.deepEqual(adapter.state.progress[5], rec({ status: 'review', box: 2, extra: 1 }));
    assert.ok(adapter.state.progress[6]);
  });
});

describe('createWordProgress: cache', () => {
  test('adapter read once until invalidate()', () => {
    const { wp, adapter } = setup({ learned: [1], progress: { 2: rec({ status: 'learning' }) } });
    assert.equal(adapter.calls.readProgress, 0); // lazy

    for (let i = 0; i < 50; i++) {
      wp.isLearned(i);
      wp.get(i);
    }
    wp.all();
    wp.learnedIds();
    wp.dueIds();
    wp.mistakes();
    wp.mistakeStats();
    wp.filterByStatus([{ id: 1 }], 'learned');
    wp.record(3, 'view');
    wp.isLearned(3);
    assert.equal(adapter.calls.readProgress, 1);
    assert.equal(adapter.calls.readLearnedList, 1);

    // Change storage behind the module's back.
    adapter.state.progress = { 10: rec({ status: 'review' }) };
    adapter.state.learned = [];
    assert.equal(wp.isLearned(10), false); // stale until invalidate
    wp.invalidate();
    assert.equal(wp.isLearned(10), true);
    assert.equal(wp.isLearned(1), false);
    assert.equal(adapter.calls.readProgress, 2);
    assert.equal(adapter.calls.readLearnedList, 2);
  });

  test('returned records and maps are copies', () => {
    const { wp } = setup({ progress: { 1: rec({ status: 'learning', box: 1 }) } });

    const g = wp.get(1);
    g.box = 99;
    g.status = 'new';
    assert.equal(wp.get(1).box, 1);
    assert.equal(wp.isLearned(1), true);

    const m = wp.all();
    m[1].box = 77;
    m[2] = rec({ status: 'review' });
    assert.equal(wp.get(1).box, 1);
    assert.equal(wp.isLearned(2), false);

    const r = wp.record(1, 'view');
    r.record.box = 55;
    assert.equal(wp.get(1).box, 1);

    const list = wp.learnedIds();
    list.push(1234);
    assert.equal(wp.isLearned(1234), false);

    const mk = wp.record(3, 'wrong') && wp.mistakes();
    mk[0].wrongCount = 0;
    assert.equal(wp.get(3).wrongCount, 1);

    const e = wp.get(999);
    e.status = 'review';
    assert.equal(wp.get(999).status, 'new');
  });

  test('adapter cannot corrupt cache via written reference', () => {
    let lastWritten = null;
    const adapter = {
      readProgress: () => ({}),
      readLearnedList: () => [],
      writeProgress: (map) => { lastWritten = map; },
      writeLearnedList: () => {}
    };
    const wp = createWordProgress({ adapter, now: () => T0 });
    wp.record(1, 'view');
    lastWritten[1].status = 'new';
    assert.equal(wp.get(1).status, 'learning');
  });

  test('input data read from the adapter is not mutated', () => {
    const progress = { 1: rec({ status: 'learning', box: 1, dueAt: T0 - 1 }) };
    const snapshot = clone(progress);
    const adapter = {
      readProgress: () => progress,
      readLearnedList: () => [],
      writeProgress: () => {},
      writeLearnedList: () => {}
    };
    const wp = createWordProgress({ adapter, now: () => T0 });
    wp.record(1, 'correct');
    assert.deepEqual(progress, snapshot);
  });
});

describe('createWordProgress: queries', () => {
  test('dueIds: due only, most overdue first, ties by id asc', () => {
    const { wp } = setup({
      progress: {
        5: rec({ status: 'learning', dueAt: T0 - 100 }),
        3: rec({ status: 'review', dueAt: T0 - 100 }),
        1: rec({ status: 'review', dueAt: T0 - 5000 }),
        2: rec({ status: 'review', dueAt: T0 + 1 }),                         // not due
        4: rec({ status: 'new', dueAt: T0 - 9999 }),                         // not learned
        6: rec({ status: 'review', dueAt: null, lastReviewedAt: T0 - 2 * DAY_MS }), // fallback
        7: rec({ status: 'review', dueAt: T0 })                              // exactly due
      }
    });
    assert.deepEqual(wp.dueIds(), [6, 1, 3, 5, 7]);
  });

  test('mistakes / mistakeIds / mistakeStats honour RESOLVE_STREAK', () => {
    const { wp } = setup({
      progress: {
        4: rec({ status: 'learning', wrongCount: 2, consecutiveCorrect: RESOLVE_STREAK - 1 }),
        2: rec({ status: 'review', wrongCount: 1, consecutiveCorrect: RESOLVE_STREAK }),
        1: rec({ status: 'learning', wrongCount: 1, consecutiveCorrect: 0 }),
        3: rec({ status: 'review', wrongCount: 0, consecutiveCorrect: 0 })
      }
    });
    assert.deepEqual(wp.mistakeIds(), [1, 4]);
    const list = wp.mistakes();
    assert.deepEqual(list.map((m) => [m.id, m.isResolved]), [[1, false], [2, true], [4, false]]);
    assert.equal(list[1].wrongCount, 1);
    assert.equal(list[1].status, 'review');
    assert.deepEqual(wp.mistakeStats(), { total: 3, active: 2, resolved: 1 });
  });

  test('mistake resolves after RESOLVE_STREAK correct answers via record()', () => {
    const { wp, clock } = setup();
    wp.record(1, 'wrong');
    for (let i = 0; i < RESOLVE_STREAK - 1; i++) {
      clock.advance(1000);
      wp.record(1, 'correct');
    }
    assert.deepEqual(wp.mistakeIds(), [1]);
    wp.record(1, 'correct');
    assert.deepEqual(wp.mistakeIds(), []);
    assert.deepEqual(wp.mistakeStats(), { total: 1, active: 0, resolved: 1 });
  });

  test('empty store', () => {
    const { wp } = setup();
    assert.deepEqual(wp.all(), {});
    assert.deepEqual(wp.learnedIds(), []);
    assert.equal(wp.learnedCount(), 0);
    assert.deepEqual(wp.dueIds(), []);
    assert.deepEqual(wp.mistakeIds(), []);
    assert.deepEqual(wp.mistakes(), []);
    assert.deepEqual(wp.mistakeStats(), { total: 0, active: 0, resolved: 0 });
    assert.deepEqual(wp.get(1), emptyRecord());
  });
});

describe('createWordProgress: filterByStatus', () => {
  const data = {
    learned: [1],
    progress: {
      2: rec({ status: 'learning', dueAt: T0 - 10 }),
      3: rec({ status: 'review', dueAt: T0 - 1000, wrongCount: 1 }),
      4: rec({ status: 'review', dueAt: T0 + DAY_MS, wrongCount: 1, consecutiveCorrect: 3 }),
      5: rec({ status: 'learning', dueAt: T0 - 10 })
    }
  };
  const words = [5, 4, 3, 2, 1, 6].map((id) => ({ id, word: `w${id}` }));

  test('all / undefined / unknown → copy in input order', () => {
    const { wp } = setup(data);
    for (const status of ['all', undefined, 'nope']) {
      const out = wp.filterByStatus(words, status);
      assert.deepEqual(out, words);
      assert.notEqual(out, words);
    }
  });

  test('learned / unlearned keep input order', () => {
    const { wp } = setup(data);
    assert.deepEqual(wp.filterByStatus(words, 'learned').map((w) => w.id), [5, 4, 3, 2, 1]);
    assert.deepEqual(wp.filterByStatus(words, 'unlearned').map((w) => w.id), [6]);
  });

  test('mistakes → only active mistakes, input order', () => {
    const { wp } = setup(data);
    assert.deepEqual(wp.filterByStatus(words, 'mistakes').map((w) => w.id), [3]);
  });

  test('due → most overdue first, ties keep input order', () => {
    const { wp } = setup(data);
    assert.deepEqual(wp.filterByStatus(words, 'due').map((w) => w.id), [3, 5, 2]);
    const reordered = [2, 5, 3].map((id) => ({ id }));
    assert.deepEqual(wp.filterByStatus(reordered, 'due').map((w) => w.id), [3, 2, 5]);
  });

  test('custom getId and string ids', () => {
    const { wp } = setup(data);
    const items = ['5', '6', '1', '3'];
    assert.deepEqual(wp.filterByStatus(items, 'learned', (x) => x), ['5', '1', '3']);
    const nested = [{ w: { wid: 6 } }, { w: { wid: 3 } }];
    assert.deepEqual(wp.filterByStatus(nested, 'mistakes', (x) => x.w.wid), [nested[1]]);
  });

  test('returns original item references, does not mutate input', () => {
    const { wp } = setup(data);
    const input = words.slice();
    const out = wp.filterByStatus(input, 'learned');
    assert.equal(out[0], words[0]);
    assert.deepEqual(input, words);
  });

  test('non-array items → []', () => {
    const { wp } = setup(data);
    assert.deepEqual(wp.filterByStatus(null, 'all'), []);
    assert.deepEqual(wp.filterByStatus(undefined, 'due'), []);
  });

  test('due ordering follows injected clock', () => {
    const { wp, clock } = setup(data);
    assert.deepEqual(wp.filterByStatus(words, 'due').map((w) => w.id), [3, 5, 2]);
    clock.advance(2 * DAY_MS);
    assert.deepEqual(wp.filterByStatus(words, 'due').map((w) => w.id), [3, 5, 2, 4]);
  });
});

describe('createWordProgress: invalid input', () => {
  test('invalid ids', () => {
    const { wp, adapter } = setup();
    for (const bad of [0, '0', NaN, 'abc', null, undefined, '', -1, 1.5]) {
      assert.equal(wp.record(bad, 'view'), null, `record(${String(bad)})`);
      assert.deepEqual(wp.get(bad), emptyRecord());
      assert.equal(wp.isLearned(bad), false);
    }
    assert.equal(adapter.calls.writeProgress, 0);
    assert.equal(adapter.calls.writeLearnedList, 0);
  });

  test('garbage adapter data → treated as empty / skipped', () => {
    for (const [progress, learned] of [
      [null, null],
      ['oops', 'oops'],
      [42, { a: 1 }],
      [[1, 2, 3], 7]
    ]) {
      const adapter = {
        readProgress: () => progress,
        readLearnedList: () => learned,
        writeProgress: () => {},
        writeLearnedList: () => {}
      };
      const wp = createWordProgress({ adapter, now: () => T0 });
      assert.deepEqual(wp.all(), {});
      assert.deepEqual(wp.learnedIds(), []);
      assert.deepEqual(wp.dueIds(), []);
      assert.deepEqual(wp.mistakeStats(), { total: 0, active: 0, resolved: 0 });
      assert.equal(wp.record(1, 'view').newlyLearned, true);
    }
  });

  test('garbage entries inside valid containers are skipped', () => {
    const { wp } = setup({
      learned: [1, 'x', null, 0, '3', -2],
      progress: { 2: rec({ status: 'learning' }), abc: rec({ status: 'review' }), 0: rec({ status: 'review' }), 4: null, 5: 'str', 6: [1] }
    });
    assert.deepEqual(wp.learnedIds().sort((a, b) => a - b), [1, 2, 3]);
    assert.deepEqual(Object.keys(wp.all()), ['2']);
  });

  test('adapter that throws on read → empty', () => {
    const adapter = {
      readProgress: () => { throw new Error('boom'); },
      readLearnedList: () => { throw new Error('boom'); },
      writeProgress: () => {},
      writeLearnedList: () => {}
    };
    const wp = createWordProgress({ adapter, now: () => T0 });
    assert.deepEqual(wp.all(), {});
    assert.equal(wp.isLearned(1), false);
  });
});
