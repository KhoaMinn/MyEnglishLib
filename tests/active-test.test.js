import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { savedTestStatus, ACTIVE_TEST_TTL_MS } from '../js/core/practice/active-test.js';

const NOW = 1_800_000_000_000;
const rec = (session = { index: 2, result: null }, extra = {}) => ({
  type: 'quiz', timestamp: NOW - 1000, engineState: { v: 2, kind: 'quiz', session }, ...extra
});
const finished = () => rec({ index: 9, result: { score: 7, total: 10 } });

describe('savedTestStatus', () => {
  test('nothing saved → none', () => {
    assert.equal(savedTestStatus(null, { now: NOW }), 'none');
    assert.equal(savedTestStatus(undefined, { now: NOW }), 'none');
  });

  test('a test in progress is unfinished, on reload or not', () => {
    assert.equal(savedTestStatus(rec(), { now: NOW, isReload: false }), 'unfinished');
    assert.equal(savedTestStatus(rec(), { now: NOW, isReload: true }), 'unfinished');
  });

  test('a finished test comes back only on reload (F5 on the result screen)', () => {
    assert.equal(savedTestStatus(finished(), { now: NOW, isReload: true }), 'finished');
    assert.equal(savedTestStatus(finished(), { now: NOW, isReload: false }), 'discard');
    assert.equal(savedTestStatus(finished(), { now: NOW }), 'discard');
  });

  test('older than 24 hours → discard', () => {
    const old = rec(undefined, { timestamp: NOW - ACTIVE_TEST_TTL_MS - 1 });
    assert.equal(savedTestStatus(old, { now: NOW, isReload: true }), 'discard');
    const edge = rec(undefined, { timestamp: NOW - ACTIVE_TEST_TTL_MS });
    assert.equal(savedTestStatus(edge, { now: NOW }), 'unfinished');
  });

  test('legacy, broken and real-time game records → discard', () => {
    assert.equal(savedTestStatus({ type: 'quiz', engineState: { v: 1, session: {} } }, { now: NOW }), 'discard');
    assert.equal(savedTestStatus({ type: 'quiz' }, { now: NOW }), 'discard');
    assert.equal(savedTestStatus({ engineState: { v: 2 } }, { now: NOW }), 'discard');
    assert.equal(savedTestStatus(rec(undefined, { type: 'word-rain' }), { now: NOW }), 'discard');
    assert.equal(savedTestStatus(rec(undefined, { type: 'match' }), { now: NOW }), 'discard');
    assert.equal(savedTestStatus('oops', { now: NOW }), 'discard');
  });
});
