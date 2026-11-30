import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createPracticeSession, restorePracticeSession } from '../js/core/session/practice-session.js';

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

function createMemoryRecorder({ cpResult = { passed: true, percent: 100, nextStage: 2 }, throwing = false } = {}) {
  const calls = { recordAnswer: [], finishCheckpoint: [], recordAttempt: [], incrementCompletedTests: 0 };
  const maybeThrow = () => { if (throwing) throw new Error('boom'); };
  return {
    calls,
    recordAnswer(wordId, correct, details) { calls.recordAnswer.push({ wordId, correct, details }); maybeThrow(); },
    finishCheckpoint(stageId, score, total) { calls.finishCheckpoint.push({ stageId, score, total }); maybeThrow(); return cpResult; },
    recordAttempt(attempt) { calls.recordAttempt.push(attempt); maybeThrow(); },
    incrementCompletedTests() { calls.incrementCompletedTests++; maybeThrow(); }
  };
}

const makeQuestions = (n) => Array.from({ length: n }, (_, i) => ({ targetId: 100 + i, prompt: `q${i}` }));

const roundTrip = (session, recorder) =>
  restorePracticeSession(JSON.parse(JSON.stringify(session.getState())), { recorder });

/** Answer every question following the `pattern` of booleans. */
function play(session, pattern) {
  pattern.forEach((ok, i) => {
    session.answer(ok, { choice: i });
    session.next();
  });
}

// ---------------------------------------------------------------------------
// Basics
// ---------------------------------------------------------------------------

test('current() describes the active question and next() advances without finishing', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), recorder: rec });

  assert.equal(s.kind, 'quiz');
  assert.deepEqual(s.current(), { index: 0, total: 2, question: { targetId: 100, prompt: 'q0' }, answer: null, isLast: false });
  assert.deepEqual(s.next(), { done: false });
  assert.equal(s.current().index, 1);
  assert.equal(s.current().isLast, true);
  assert.deepEqual(s.next(), { done: true });
  assert.equal(s.current().index, 1);
  assert.equal(s.isFinished(), false);
});

test('answer() records once per question and later answers are ignored', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), recorder: rec });

  assert.deepEqual(s.answer(true, { selected: 100 }, { mode: 'en_to_vi' }), { correct: true, recorded: true });
  assert.deepEqual(s.answer(false, { selected: 5 }), { correct: true, recorded: false });
  assert.equal(rec.calls.recordAnswer.length, 1);
  assert.deepEqual(rec.calls.recordAnswer[0], { wordId: 100, correct: true, details: { kind: 'quiz', mode: 'en_to_vi' } });
  assert.deepEqual(s.current().answer, { correct: true, payload: { selected: 100 } });
  assert.equal(s.answeredCount(), 1);

  s.next();
  assert.deepEqual(s.answer(0, { selected: 7 }), { correct: false, recorded: true });
  assert.equal(rec.calls.recordAnswer[1].correct, false);
  assert.equal(s.score(), 1);
  assert.equal(s.answeredCount(), 2);
});

test('wrongAnswers() lists wrong answers in question order with payloads', () => {
  const s = createPracticeSession({ kind: 'fill-blank', questions: makeQuestions(4), recorder: createMemoryRecorder() });
  play(s, [false, true, false, true]);
  assert.deepEqual(s.wrongAnswers(), [
    { index: 0, question: { targetId: 100, prompt: 'q0' }, payload: { choice: 0 } },
    { index: 2, question: { targetId: 102, prompt: 'q2' }, payload: { choice: 2 } }
  ]);
});

test('createPracticeSession validates questions and kind', () => {
  assert.throws(() => createPracticeSession({ kind: 'quiz', questions: [{ targetId: '1' }] }), TypeError);
  assert.throws(() => createPracticeSession({ kind: 'quiz', questions: null }), TypeError);
  assert.throws(() => createPracticeSession({ questions: makeQuestions(1) }), TypeError);
});

test('does not mutate caller objects and returns copies', () => {
  const questions = makeQuestions(2);
  const meta = { mode: 'mixed', stageId: 3 };
  const config = { poolIds: [1, 2, 3] };
  const s = createPracticeSession({ kind: 'quiz', questions, meta, config, recorder: createMemoryRecorder() });

  questions[0].prompt = 'changed';
  meta.mode = 'changed';
  config.poolIds.push(99);
  assert.equal(s.current().question.prompt, 'q0');
  assert.equal(s.meta.mode, 'mixed');
  assert.deepEqual(s.config.poolIds, [1, 2, 3]);

  s.current().question.prompt = 'x';
  s.meta.mode = 'x';
  s.config.poolIds.length = 0;
  assert.equal(s.current().question.prompt, 'q0');
  assert.equal(s.meta.mode, 'mixed');
  assert.deepEqual(s.config.poolIds, [1, 2, 3]);

  const rm = s.retryMeta();
  rm.stageId = 42;
  assert.equal(s.meta.stageId, 3);
});

// ---------------------------------------------------------------------------
// Finish & recording policy
// ---------------------------------------------------------------------------

test('finish() on a practice session records an attempt once and caches the result', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(3), meta: { mode: 'mixed', stageId: 4 }, recorder: rec });
  play(s, [true, false, true]);

  const r = s.finish();
  assert.deepEqual(r, {
    kind: 'quiz', score: 2, total: 3, percent: 67,
    wrong: [{ index: 1, question: { targetId: 101, prompt: 'q1' }, payload: { choice: 1 } }],
    isRetry: false, isCheckpoint: false, checkpoint: null
  });
  assert.equal(rec.calls.incrementCompletedTests, 1);
  assert.deepEqual(rec.calls.recordAttempt, [
    { type: 'quiz', mode: 'mixed', stage: 4, score: 2, total: 3, percentage: 67, isRetry: false }
  ]);
  assert.equal(rec.calls.finishCheckpoint.length, 0);

  assert.deepEqual(s.finish(), r);
  assert.equal(rec.calls.incrementCompletedTests, 1);
  assert.equal(rec.calls.recordAttempt.length, 1);
  assert.equal(s.isFinished(), true);
});

test('recordAttempt omits mode when undefined and uses stage null without stageId', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'scramble', questions: makeQuestions(1), recorder: rec });
  play(s, [true]);
  s.finish();
  assert.deepEqual(rec.calls.recordAttempt, [
    { type: 'scramble', stage: null, score: 1, total: 1, percentage: 100, isRetry: false }
  ]);
  assert.equal(Object.hasOwn(rec.calls.recordAttempt[0], 'mode'), false);
});

test('checkpoint session calls finishCheckpoint and returns its result', () => {
  const cp = { passed: false, percent: 40, nextStage: null };
  const rec = createMemoryRecorder({ cpResult: cp });
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(5), meta: { isCheckpoint: true, stageId: 2, mode: 'mixed' }, recorder: rec });
  play(s, [true, true, false, false, false]);

  const r = s.finish();
  assert.deepEqual(rec.calls.finishCheckpoint, [{ stageId: 2, score: 2, total: 5 }]);
  assert.equal(rec.calls.recordAttempt.length, 0);
  assert.equal(rec.calls.incrementCompletedTests, 1);
  assert.equal(r.isCheckpoint, true);
  assert.equal(r.percent, 40);
  assert.deepEqual(r.checkpoint, cp);
});

test('a retry of a checkpoint never counts as a checkpoint (B1)', () => {
  const rec = createMemoryRecorder();
  const first = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), meta: { isCheckpoint: true, stageId: 2 }, recorder: rec });
  play(first, [false, false]);
  first.finish();

  const retryMeta = first.retryMeta();
  assert.deepEqual(retryMeta, { isCheckpoint: true, stageId: 2, isRetry: true });
  const retry = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), meta: retryMeta, recorder: rec });
  play(retry, [true, true]);
  const r = retry.finish();

  assert.equal(rec.calls.finishCheckpoint.length, 1, 'only the original run is a checkpoint');
  assert.equal(r.checkpoint, null);
  assert.equal(r.isRetry, true);
  assert.equal(r.isCheckpoint, true);
  assert.deepEqual(rec.calls.recordAttempt, [
    { type: 'quiz', stage: 2, score: 2, total: 2, percentage: 100, isRetry: true }
  ]);

  assert.deepEqual(retry.restartMeta(), { isCheckpoint: true, stageId: 2, isRetry: false });
});

test('checkpoint without stageId falls back to recordAttempt', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(1), meta: { isCheckpoint: true }, recorder: rec });
  play(s, [true]);
  assert.equal(s.finish().checkpoint, null);
  assert.equal(rec.calls.finishCheckpoint.length, 0);
  assert.equal(rec.calls.recordAttempt.length, 1);
});

test('percent rounds and is 0 for an empty session', () => {
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(3), recorder: createMemoryRecorder() });
  play(s, [true, false, false]);
  assert.equal(s.finish().percent, 33);

  const empty = createPracticeSession({ kind: 'quiz', questions: [], recorder: createMemoryRecorder() });
  assert.deepEqual(empty.current(), { index: 0, total: 0, question: null, answer: null, isLast: true });
  assert.deepEqual(empty.answer(true), { correct: true, recorded: false });
  assert.deepEqual(empty.next(), { done: true });
  const r = empty.finish();
  assert.equal(r.percent, 0);
  assert.equal(r.total, 0);
});

test('unanswered questions count as not correct and not wrong', () => {
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(3), recorder: createMemoryRecorder() });
  s.answer(true);
  const r = s.finish();
  assert.equal(r.score, 1);
  assert.equal(r.total, 3);
  assert.deepEqual(r.wrong, []);
});

test('answer() after finish is not recorded', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), recorder: rec });
  s.answer(true);
  s.next();
  s.finish();
  assert.deepEqual(s.answer(true), { correct: true, recorded: false });
  assert.equal(rec.calls.recordAnswer.length, 1);
  assert.equal(s.current().answer, null);
});

test('a throwing recorder never breaks the session', (t) => {
  t.mock.method(console, 'warn', () => {});
  const rec = createMemoryRecorder({ throwing: true });
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), meta: { isCheckpoint: true, stageId: 1 }, recorder: rec });

  assert.deepEqual(s.answer(true), { correct: true, recorded: true });
  s.next();
  s.answer(false);
  const r = s.finish();
  assert.equal(r.score, 1);
  assert.equal(r.checkpoint, null);
  assert.equal(s.isFinished(), true);
  assert.ok(console.warn.mock.callCount() >= 3);

  const practice = createPracticeSession({ kind: 'quiz', questions: makeQuestions(1), recorder: rec });
  practice.answer(true);
  assert.equal(practice.finish().score, 1);
});

test('works without a recorder', () => {
  const s = createPracticeSession({ kind: 'mistakes', questions: makeQuestions(1) });
  assert.deepEqual(s.answer(true), { correct: true, recorded: true });
  assert.equal(s.finish().score, 1);
});

// ---------------------------------------------------------------------------
// State round-trip
// ---------------------------------------------------------------------------

test('getState() is JSON-safe and versioned', () => {
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), meta: { mode: 'mixed' }, config: { poolIds: [1, 2] }, recorder: createMemoryRecorder() });
  s.answer(false, { selected: 3 });
  const state = s.getState();
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  assert.deepEqual(state, {
    v: 1, kind: 'quiz', questions: makeQuestions(2), index: 0,
    answers: [{ correct: false, payload: { selected: 3 } }, null],
    meta: { mode: 'mixed' }, config: { poolIds: [1, 2] }, result: null
  });
  state.answers[0].correct = true;
  assert.equal(s.current().answer.correct, false, 'state is a copy');
});

test('mid-session round-trip behaves identically', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(3), meta: { mode: 'en_to_vi', stageId: 1 }, config: { count: 3 }, recorder: rec });
  s.answer(true, { selected: 100 });
  s.next();
  s.answer(false, { selected: 9 });

  const r = roundTrip(s, rec);
  assert.ok(r);
  assert.equal(r.kind, 'quiz');
  assert.deepEqual(r.meta, s.meta);
  assert.deepEqual(r.config, s.config);
  assert.deepEqual(r.current(), s.current());
  assert.equal(r.score(), 1);
  assert.equal(r.answeredCount(), 2);
  assert.deepEqual(r.wrongAnswers(), s.wrongAnswers());

  // already-answered current question stays locked after restore
  assert.deepEqual(r.answer(true), { correct: false, recorded: false });
  assert.equal(rec.calls.recordAnswer.length, 2);

  assert.deepEqual(r.next(), { done: false });
  r.answer(true);
  assert.equal(rec.calls.recordAnswer.length, 3);
  const result = r.finish();
  assert.equal(result.score, 2);
  assert.equal(rec.calls.recordAttempt.length, 1);
});

test('finished round-trip keeps the cached result and never re-records', () => {
  const rec = createMemoryRecorder();
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2), meta: { isCheckpoint: true, stageId: 5 }, recorder: rec });
  play(s, [true, false]);
  const result = s.finish();
  assert.equal(rec.calls.finishCheckpoint.length, 1);

  const r = roundTrip(s, rec);
  assert.ok(r);
  assert.equal(r.isFinished(), true);
  assert.deepEqual(r.finish(), result);
  assert.equal(rec.calls.finishCheckpoint.length, 1);
  assert.equal(rec.calls.incrementCompletedTests, 1);
  assert.deepEqual(r.answer(true), { correct: false, recorded: false });
  assert.deepEqual(r.getState(), s.getState());
});

test('restorePracticeSession returns null for invalid state', () => {
  const valid = createPracticeSession({ kind: 'quiz', questions: makeQuestions(2) }).getState();
  const variants = [
    null,
    undefined,
    'nope',
    [],
    {},
    { ...valid, v: 2 },
    { ...valid, v: undefined },
    { ...valid, kind: '' },
    { ...valid, questions: 'x' },
    { ...valid, questions: [{ targetId: 'a' }, { targetId: 2 }] },
    { ...valid, answers: [null] },
    { ...valid, answers: [{ correct: 'yes' }, null] },
    { ...valid, index: 2 },
    { ...valid, index: -1 },
    { ...valid, index: 0.5 },
    { ...valid, meta: [] },
    { ...valid, config: 'x' },
    { ...valid, result: 5 }
  ];
  for (const state of variants) {
    assert.equal(restorePracticeSession(state, { recorder: createMemoryRecorder() }), null, JSON.stringify(state));
  }
  assert.ok(restorePracticeSession(valid, {}));
  assert.ok(restorePracticeSession(valid));
});

test('streak đếm câu đúng liên tiếp tới câu hiện tại, câu sai đặt lại về 0', () => {
  const s = createPracticeSession({ kind: 'quiz', questions: makeQuestions(5), recorder: createMemoryRecorder() });
  assert.equal(s.streak(), 0);
  const seq = [true, true, false, true, true];
  const seen = seq.map((ok, i) => {
    s.answer(ok);
    const n = s.streak();
    if (i < seq.length - 1) s.next();
    return n;
  });
  assert.deepEqual(seen, [1, 2, 0, 1, 2]);
  // khôi phục phiên giữ nguyên chuỗi
  const restored = restorePracticeSession(s.getState(), { recorder: createMemoryRecorder() });
  assert.equal(restored.streak(), 2);
});
