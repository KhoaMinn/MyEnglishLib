import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildChoiceQuestions } from '../js/core/session/choice-questions.js';

const w = (id, word, meaning_vi, pos = 'noun') => ({ id, word, meaning_vi, pos, level: 'A1' });

const nouns = [
  w(1, 'cat', 'con mèo'),
  w(2, 'dog', 'con chó'),
  w(3, 'bird', 'con chim'),
  w(4, 'fish', 'con cá'),
  w(5, 'horse', 'con ngựa'),
  w(6, 'cow', 'con bò')
];
const verbs = [
  w(11, 'run', 'chạy', 'verb'),
  w(12, 'eat', 'ăn', 'verb'),
  w(13, 'sleep', 'ngủ', 'verb'),
  w(14, 'swim', 'bơi', 'verb')
];

const ids = (list) => list.map((x) => x.id);
const REPEAT = 50;

function assertWellFormed(q, optionCount) {
  assert.equal(q.options.length, optionCount);
  assert.equal(new Set(ids(q.options)).size, q.options.length, 'no duplicate ids');
  assert.ok(ids(q.options).includes(q.targetId), 'target is an option');
  assert.equal(q.correctOptionId, q.targetId);
  assert.equal(q.target.id, q.targetId);
}

test('one question per target in the given order with 4 options', () => {
  const targets = [nouns[2], nouns[0], verbs[1]];
  const qs = buildChoiceQuestions(targets, { pool: [...nouns, ...verbs] });
  assert.equal(qs.length, 3);
  assert.deepEqual(qs.map((q) => q.targetId), [3, 1, 12]);
  qs.forEach((q) => assertWellFormed(q, 4));
});

test('pool defaults to targets', () => {
  const qs = buildChoiceQuestions(nouns);
  assert.equal(qs.length, nouns.length);
  qs.forEach((q) => {
    assertWellFormed(q, 4);
    q.options.forEach((o) => assert.ok(nouns.includes(o)));
  });
});

test('mixed mode alternates en_to_vi / vi_to_en; fixed modes stay fixed', () => {
  const mixed = buildChoiceQuestions(nouns, { mode: 'mixed' });
  assert.deepEqual(mixed.map((q) => q.type), ['en_to_vi', 'vi_to_en', 'en_to_vi', 'vi_to_en', 'en_to_vi', 'vi_to_en']);
  assert.ok(buildChoiceQuestions(nouns, { mode: 'en_to_vi' }).every((q) => q.type === 'en_to_vi'));
  assert.ok(buildChoiceQuestions(nouns, { mode: 'vi_to_en' }).every((q) => q.type === 'vi_to_en'));
  assert.deepEqual(buildChoiceQuestions(nouns.slice(0, 2)).map((q) => q.type), ['en_to_vi', 'vi_to_en']);
});

test('prefers distractors with the same pos as the target', () => {
  const pool = [...verbs, nouns[0], nouns[1]];
  for (let i = 0; i < REPEAT; i++) {
    const [q] = buildChoiceQuestions([verbs[0]], { pool });
    const distractors = q.options.filter((o) => o.id !== q.targetId);
    assert.deepEqual(distractors.map((o) => o.pos), ['verb', 'verb', 'verb']);
  }
  // only 1 other verb → it must be included, the rest come from other pos
  for (let i = 0; i < REPEAT; i++) {
    const [q] = buildChoiceQuestions([verbs[0]], { pool: [verbs[0], verbs[1], ...nouns] });
    assertWellFormed(q, 4);
    assert.ok(ids(q.options).includes(12));
  }
});

test('never shows two options with the same displayed text', () => {
  const target = w(1, 'big', 'to, lớn', 'adj');
  const pool = [
    target,
    w(2, 'large', ' To, Lớn ', 'adj'), // same meaning_vi as target (trim + case)
    w(3, 'huge', 'khổng lồ', 'adj'),
    w(4, 'great', 'khổng lồ', 'adj'), // same meaning_vi as #3
    w(5, 'small', 'nhỏ', 'adj'),
    w(6, 'tiny', 'nhỏ xíu', 'adj')
  ];
  for (let i = 0; i < REPEAT; i++) {
    const [q] = buildChoiceQuestions([target], { pool, mode: 'en_to_vi' });
    assertWellFormed(q, 4);
    const texts = q.options.map((o) => o.meaning_vi.trim().toLowerCase());
    assert.equal(new Set(texts).size, 4);
    assert.ok(!ids(q.options).includes(2));
  }
  // vi_to_en compares the English word instead
  const homographs = [w(1, 'bat', 'con dơi'), w(2, 'Bat ', 'gậy bóng chày'), w(3, 'cat', 'con mèo'), w(4, 'rat', 'con chuột'), w(5, 'hat', 'cái mũ')];
  for (let i = 0; i < REPEAT; i++) {
    const [q] = buildChoiceQuestions([homographs[0]], { pool: homographs, mode: 'vi_to_en' });
    assertWellFormed(q, 4);
    assert.ok(!ids(q.options).includes(2));
  }
});

test('uses fallback when the pool is too small, without duplicates or the target', () => {
  const pool = [nouns[0], nouns[1]];
  const fallback = [nouns[0], nouns[1], nouns[2], nouns[2], nouns[3]];
  for (let i = 0; i < REPEAT; i++) {
    const [q] = buildChoiceQuestions([nouns[0]], { pool, fallback });
    assertWellFormed(q, 4);
    assert.deepEqual(ids(q.options).sort(), [1, 2, 3, 4]);
  }
});

test('uses fallback when pool distractors are filtered out by display text', () => {
  const target = w(1, 'cat', 'con mèo');
  const pool = [target, w(2, 'kitty', 'con mèo'), w(3, 'kitten', 'con mèo'), w(4, 'dog', 'con chó')];
  const fallback = [w(20, 'bird', 'con chim'), w(21, 'fish', 'con cá')];
  const [q] = buildChoiceQuestions([target], { pool, fallback, mode: 'en_to_vi' });
  assertWellFormed(q, 4);
  assert.deepEqual(ids(q.options).sort((a, b) => a - b), [1, 4, 20, 21]);
});

test('does not use fallback when the pool is large enough', () => {
  const fallback = verbs;
  for (let i = 0; i < REPEAT; i++) {
    const [q] = buildChoiceQuestions([nouns[0]], { pool: nouns, fallback });
    q.options.forEach((o) => assert.ok(nouns.includes(o)));
  }
});

test('tiny pools return fewer options and never crash', () => {
  const [solo] = buildChoiceQuestions([nouns[0]]);
  assert.deepEqual(ids(solo.options), [1]);

  const two = buildChoiceQuestions(nouns.slice(0, 2));
  two.forEach((q) => assertWellFormed(q, 2));

  const dupText = [w(1, 'a', 'x'), w(2, 'b', 'x'), w(3, 'c', 'x')];
  buildChoiceQuestions(dupText, { mode: 'en_to_vi' }).forEach((q) => assertWellFormed(q, 1));

  assert.deepEqual(buildChoiceQuestions([]), []);
  assert.deepEqual(buildChoiceQuestions(undefined), []);
  assert.equal(buildChoiceQuestions([nouns[0]], { pool: null, fallback: null })[0].options.length, 1);
});

test('optionCount is respected', () => {
  buildChoiceQuestions(nouns, { optionCount: 3 }).forEach((q) => assertWellFormed(q, 3));
  buildChoiceQuestions(nouns, { optionCount: 6 }).forEach((q) => assertWellFormed(q, 6));
  buildChoiceQuestions(nouns, { optionCount: 1 }).forEach((q) => assertWellFormed(q, 1));
});

test('does not mutate inputs and output is JSON-safe', () => {
  const pool = [...nouns];
  const before = JSON.stringify(pool);
  const qs = buildChoiceQuestions(pool.slice(0, 3), { pool });
  assert.equal(JSON.stringify(pool), before);
  assert.deepEqual(JSON.parse(JSON.stringify(qs)), qs);
});

test('same part of speech also read from real data shape part_of_speech.abbr', () => {
  const real = (id, word, meaning_vi, abbr) => ({ id, word, meaning_vi, part_of_speech: { abbr }, level: 'A1' });
  const target = real(100, 'run', 'chạy', 'v');
  const pool = [
    target,
    real(101, 'jump', 'nhảy', 'v'), real(102, 'swim', 'bơi', 'v'), real(103, 'sing', 'hát', 'v'),
    real(201, 'table', 'cái bàn', 'n'), real(202, 'chair', 'cái ghế', 'n'), real(203, 'door', 'cửa', 'n')
  ];
  for (let i = 0; i < 20; i++) {
    const [q] = buildChoiceQuestions([target], { pool, mode: 'en_to_vi' });
    const distractors = q.options.filter((o) => o.id !== target.id);
    assert.deepEqual(distractors.map((o) => o.part_of_speech.abbr), ['v', 'v', 'v']);
  }
});
