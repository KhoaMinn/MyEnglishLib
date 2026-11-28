import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  MISTAKE_FORMATS, MISTAKE_COUNT_ALL, parseMistakeFormat, parseMistakeCount, pickMistakeTargets
} from '../js/core/practice/mistake-targets.js';

describe('parseMistakeFormat', () => {
  test('known formats pass, others fall back to quiz', () => {
    assert.deepEqual(MISTAKE_FORMATS, ['quiz', 'word-rain']);
    assert.equal(parseMistakeFormat('word-rain'), 'word-rain');
    assert.equal(parseMistakeFormat('quiz'), 'quiz');
    assert.equal(parseMistakeFormat('scramble'), 'quiz');
    assert.equal(parseMistakeFormat(undefined), 'quiz');
  });
});

describe('parseMistakeCount', () => {
  test('all, positive integers, fallback', () => {
    assert.equal(parseMistakeCount('all'), MISTAKE_COUNT_ALL);
    assert.equal(parseMistakeCount('20'), 20);
    assert.equal(parseMistakeCount(30), 30);
    assert.equal(parseMistakeCount('0'), 10);
    assert.equal(parseMistakeCount(-5), 10);
    assert.equal(parseMistakeCount('abc'), 10);
    assert.equal(parseMistakeCount(null), 10);
  });
});

describe('pickMistakeTargets', () => {
  const mistakes = [
    { id: 1, wrongCount: 1 },
    { id: 2, wrongCount: 5 },
    { id: 3, wrongCount: 3 },
    { id: 4 },
    null
  ];

  test('most-wrong first, cut to count', () => {
    assert.deepEqual(pickMistakeTargets(mistakes, 2).map(m => m.id), [2, 3]);
  });

  test('all returns every known mistake', () => {
    assert.deepEqual(pickMistakeTargets(mistakes, 'all').map(m => m.id), [2, 3, 1, 4]);
  });

  test('count larger than list returns the whole list', () => {
    assert.equal(pickMistakeTargets(mistakes, 30).length, 4);
  });

  test('drops words not in the dictionary', () => {
    const known = new Set([1, 3]);
    assert.deepEqual(pickMistakeTargets(mistakes, 'all', id => known.has(id)).map(m => m.id), [3, 1]);
  });

  test('does not mutate the input', () => {
    const input = [{ id: 1, wrongCount: 1 }, { id: 2, wrongCount: 2 }];
    pickMistakeTargets(input, 'all');
    assert.deepEqual(input.map(m => m.id), [1, 2]);
  });

  test('non-array input → empty', () => {
    assert.deepEqual(pickMistakeTargets(undefined, 10), []);
  });
});
