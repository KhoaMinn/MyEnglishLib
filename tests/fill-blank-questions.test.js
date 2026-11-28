import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  headwordVariants,
  displayHeadword,
  findBlank,
  buildFillBlankQuestions,
  isBlankable
} from '../js/core/session/fill-blank-questions.js';

const REPEAT = 50;

// --------------------------------------------------------------------------
// headwordVariants / displayHeadword
// --------------------------------------------------------------------------

test('headwordVariants: annotated headwords from the contract', () => {
  assert.deepEqual(headwordVariants('catch (a bus)'), ['catch a bus', 'catch']);
  assert.deepEqual(headwordVariants('blond(e)'), ['blonde', 'blond']);
  assert.deepEqual(headwordVariants('city/town center'), ['city center', 'town center']);
  assert.deepEqual(headwordVariants('leaf/leaves'), ['leaf', 'leaves']);
  assert.deepEqual(headwordVariants('have (got) to'), ['have got to', 'have to']);
  assert.deepEqual(headwordVariants('cat'), ['cat']);
});

test('headwordVariants: normalises, de-duplicates, never empty', () => {
  assert.deepEqual(headwordVariants('  Bus   Stop '), ['bus stop']);
  assert.deepEqual(headwordVariants('stair(s)'), ['stairs', 'stair']);
  assert.deepEqual(headwordVariants('tooth/teeth'), ['tooth', 'teeth']);
  assert.deepEqual(headwordVariants('businessman/woman'), ['businessman', 'businesswoman']);
  assert.deepEqual(headwordVariants('as ... as'), ['as']);
  assert.deepEqual(headwordVariants(''), []);
  assert.deepEqual(headwordVariants(null), []);
  for (const w of ['(x)', 'a/b/c', 'x (y) (z)', '/', '...']) {
    const v = headwordVariants(w);
    assert.ok(v.length > 0, `non-empty for ${w}`);
    assert.equal(new Set(v).size, v.length, `no duplicates for ${w}`);
  }
  assert.deepEqual(headwordVariants('x (y) (z)'), ['x y z', 'x y', 'x z', 'x']);
});

test('displayHeadword: option labels', () => {
  assert.equal(displayHeadword('blond(e)'), 'blond');
  assert.equal(displayHeadword('city/town center'), 'city center');
  assert.equal(displayHeadword('catch (a bus)'), 'catch');
  assert.equal(displayHeadword('have (got) to'), 'have to');
  assert.equal(displayHeadword('leaf/leaves'), 'leaf');
  assert.equal(displayHeadword('Cat'), 'cat');
  assert.equal(displayHeadword('I'), 'I');
  assert.equal(displayHeadword("I'm"), "I'm");
  assert.equal(displayHeadword('café'), 'café');
  assert.equal(displayHeadword(''), '');
});

// --------------------------------------------------------------------------
// findBlank
// --------------------------------------------------------------------------

test('findBlank: inflection matrix on the last word', () => {
  const cases = [
    ['cat', 'Cats love milk.', 'Cats'],
    ['box', 'The boxes are heavy.', 'boxes'],
    ['play', 'We played football.', 'played'],
    ['like', 'She liked the film.', 'liked'],
    ['make', 'He is making a cake.', 'making'],
    ['stop', 'The bus stopped here.', 'stopped'],
    ['big', 'My house is bigger than yours.', 'bigger'],
    ['happy', 'She looks happier today.', 'happier'],
    ['study', 'He studies every night.', 'studies'],
    ['study', 'He studied hard.', 'studied'],
    ['quick', 'He ran quickly home.', 'quickly'],
    ['tall', 'He is the tallest boy.', 'tallest'],
    ['go', 'She goes to school.', 'goes'],
    ['swim', 'I love swimming.', 'swimming'],
    ['nice', 'This one is nicer.', 'nicer']
  ];
  for (const [word, sentence, answer] of cases) {
    const b = findBlank(sentence, word);
    assert.ok(b, `${word} in "${sentence}"`);
    assert.equal(b.answer, answer, word);
    assert.equal(b.before + b.answer + b.after, sentence, `${word} round-trips`);
  }
});

test('findBlank: no arbitrary suffixes or prefixes', () => {
  assert.equal(findBlank('Be careful on the road.', 'car'), null);
  assert.equal(findBlank('I bought a birthday card.', 'car'), null);
  assert.equal(findBlank('We sat around the campfire.', 'fire'), null);
  assert.equal(findBlank('It is a grown-up film.', 'up'), null);
  assert.equal(findBlank("It is seven o'clock.", 'clock'), null);
  const b = findBlank('Be careful, the car is coming.', 'car');
  assert.deepEqual(b, { before: 'Be careful, the ', answer: 'car', after: ' is coming.' });
});

test('findBlank: café and a.m. match literally', () => {
  assert.deepEqual(findBlank('They had breakfast at a cozy café.', 'café'),
    { before: 'They had breakfast at a cozy ', answer: 'café', after: '.' });
  assert.deepEqual(findBlank('Our bus arrives at 7:15 a.m. sharp.', 'a.m.'),
    { before: 'Our bus arrives at 7:15 ', answer: 'a.m.', after: ' sharp.' });
  assert.equal(findBlank('I am here.', 'a.m.'), null);
  assert.equal(findBlank('Meet me at the cafeteria.', 'café'), null);
});

test('findBlank: multi-word phrases, inflection only on the last word', () => {
  assert.deepEqual(findBlank('Wait for me at the next bus stop, please.', 'bus stop'),
    { before: 'Wait for me at the next ', answer: 'bus stop', after: ', please.' });
  assert.equal(findBlank('We met at two bus stops.', 'bus stop').answer, 'bus stops');
  assert.equal(findBlank('Children love to dress  up.', 'dress up').answer, 'dress  up');
  assert.equal(findBlank('She got on the bus quickly.', 'get on'), null);
});

test('findBlank: sentence-initial capital keeps original casing', () => {
  const b = findBlank('Excuse me, where is the library?', 'excuse me');
  assert.deepEqual(b, { before: '', answer: 'Excuse me', after: ', where is the library?' });
});

test('findBlank: annotated headwords use their variants', () => {
  assert.equal(findBlank('I have to finish my homework.', 'have (got) to').answer, 'have to');
  assert.equal(findBlank('I have got to go now.', 'have (got) to').answer, 'have got to');
  assert.equal(findBlank('She has beautiful blond hair.', 'blond(e)').answer, 'blond');
  assert.equal(findBlank('She is a blonde girl.', 'blond(e)').answer, 'blonde');
  assert.equal(findBlank('They took the bus to the city center.', 'city/town center').answer, 'city center');
  assert.equal(findBlank('All buses stop near the town center.', 'city/town center').answer, 'town center');
  assert.equal(findBlank('The leaves are falling.', 'leaf/leaves').answer, 'leaves');
  assert.equal(findBlank('We will catch a bus home.', 'catch (a bus)').answer, 'catch a bus');
  assert.equal(findBlank('Hurry or we will miss the bus!', 'catch (a bus)'), null);
  assert.equal(findBlank('Her mother is a businesswoman.', 'businessman/woman').answer, 'businesswoman');
  assert.equal(findBlank("Our school bell rings at seven o'clock.", 'o’clock').answer, "o'clock");
});

test('findBlank: strips double quotes, null on bad input', () => {
  const b = findBlank('“The cat is here,” she said.', 'cat');
  assert.deepEqual(b, { before: 'The ', answer: 'cat', after: ' is here, she said.' });
  assert.equal(findBlank('', 'cat'), null);
  assert.equal(findBlank(null, 'cat'), null);
  assert.equal(findBlank('The cat.', ''), null);
});

test('isBlankable', () => {
  assert.equal(isBlankable({ word: 'cat', example_en: 'My cat sleeps.' }), true);
  assert.equal(isBlankable({ word: 'cat', example_en: 'My dog sleeps.' }), false);
  assert.equal(isBlankable({ word: 'cat' }), false);
  assert.equal(isBlankable(null), false);
});

// --------------------------------------------------------------------------
// buildFillBlankQuestions
// --------------------------------------------------------------------------

const w = (id, word, example_en, abbr = 'n') => ({ id, word, example_en, part_of_speech: { abbr }, meaning_vi: `m${id}` });

const nouns = [
  w(1, 'cat', 'The cats are sleeping.'),
  w(2, 'dog', 'My dog is big.'),
  w(3, 'blond(e)', 'She has blond hair.', 'adj'),
  w(4, 'city/town center', 'We went to the city center.'),
  w(5, 'bird', 'A bird sings.'),
  w(6, 'horse', 'The horse runs.'),
  w(7, 'blond', 'Blond hair.', 'adj')
];
const verbs = [
  w(11, 'run', 'I run fast.', 'v'),
  w(12, 'eat', 'We eat rice.', 'v'),
  w(13, 'sleep', 'Babies sleep a lot.', 'v'),
  w(14, 'swim', 'Fish swim.', 'v')
];

function assertWellFormed(q, expectedCount) {
  const texts = q.options.map((o) => o.text.toLowerCase());
  if (expectedCount !== undefined) assert.equal(q.options.length, expectedCount);
  assert.equal(new Set(texts).size, texts.length, 'unique option texts');
  assert.equal(new Set(q.options.map((o) => o.id)).size, q.options.length, 'unique option ids');
  assert.equal(q.correctOptionId, q.targetId);
  assert.equal(q.item.id, q.targetId);
  const correct = q.options.find((o) => o.id === q.correctOptionId);
  assert.ok(correct, 'target is an option');
  assert.equal(correct.text, displayHeadword(q.item.word));
  assert.equal(q.before + q.answer + q.after, q.item.example_en.replace(/[“”"]/g, '').trim());
}

test('buildFillBlankQuestions: shape, display texts, same-POS preference', () => {
  const all = [...nouns, ...verbs];
  for (let r = 0; r < REPEAT; r++) {
    const { questions, skipped } = buildFillBlankQuestions([nouns[0], verbs[0], nouns[3]], { pool: all });
    assert.deepEqual(skipped, []);
    assert.deepEqual(questions.map((q) => q.targetId), [1, 11, 4]);
    questions.forEach((q) => assertWellFormed(q, 4));

    const [cat, run, center] = questions;
    assert.equal(cat.answer, 'cats');
    assert.equal(cat.options.find((o) => o.id === 1).text, 'cat', 'target label is the base form');
    assert.equal(center.options.find((o) => o.id === 4).text, 'city center');
    assert.ok(run.options.every((o) => verbs.some((v) => v.id === o.id)), 'verb target gets verb distractors');
    for (const q of questions) {
      const display = new Set(all.map((x) => displayHeadword(x.word)));
      assert.ok(q.options.every((o) => display.has(o.text)), 'all options are display headwords');
      assert.ok(q.options.every((o) => !/[()/]/.test(o.text)), 'no annotation in labels');
    }
  }
});

test('buildFillBlankQuestions: skips distractors with the same label as the target', () => {
  for (let r = 0; r < REPEAT; r++) {
    const { questions } = buildFillBlankQuestions([nouns[2]], { pool: [nouns[2], nouns[6], nouns[0], nouns[1], nouns[4]] });
    const q = questions[0];
    assertWellFormed(q, 4);
    assert.ok(!q.options.some((o) => o.id === 7), '"blond" (id 7) never appears next to "blond(e)"');
  }
});

test('buildFillBlankQuestions: skipped targets, no arbitrary fallback blank', () => {
  const bad = w(20, 'catch (a bus)', 'Hurry or we will miss the bus!', 'v');
  const noExample = { id: 21, word: 'tree', part_of_speech: { abbr: 'n' } };
  const { questions, skipped } = buildFillBlankQuestions([bad, nouns[0], noExample], { pool: nouns });
  assert.deepEqual(questions.map((q) => q.targetId), [1]);
  assert.deepEqual(skipped, [bad, noExample]);
});

test('buildFillBlankQuestions: pool then fallback, fewer options when short, never crashes', () => {
  const { questions: qs1 } = buildFillBlankQuestions([nouns[0]], { pool: [nouns[0], nouns[1]] });
  assertWellFormed(qs1[0], 2);

  for (let r = 0; r < REPEAT; r++) {
    const { questions } = buildFillBlankQuestions([nouns[0]], { pool: [nouns[0], nouns[1]], fallback: [nouns[1], ...verbs] });
    const q = questions[0];
    assertWellFormed(q, 4);
    assert.ok(q.options.some((o) => o.id === 2), 'pool distractor is used first');
  }

  const { questions: solo } = buildFillBlankQuestions([nouns[0]], { pool: [], fallback: [] });
  assertWellFormed(solo[0], 1);

  const { questions: six } = buildFillBlankQuestions([nouns[0]], { pool: [...nouns, ...verbs], optionCount: 6 });
  assertWellFormed(six[0], 6);

  assert.deepEqual(buildFillBlankQuestions(null), { questions: [], skipped: [] });
  assert.deepEqual(buildFillBlankQuestions([null, undefined]), { questions: [], skipped: [] });
  const junkPool = [null, { id: 99 }, { word: 'x' }, nouns[1]];
  assertWellFormed(buildFillBlankQuestions([nouns[0]], { pool: junkPool }).questions[0], 2);
});

test('buildFillBlankQuestions: legacy `pos` field is honoured', () => {
  const p = (id, word, pos) => ({ id, word, pos, example_en: `A ${word} here.` });
  const pool = [p(1, 'cat', 'noun'), p(2, 'dog', 'noun'), p(3, 'cow', 'noun'), p(4, 'pig', 'noun'),
    p(11, 'run', 'verb'), p(12, 'eat', 'verb'), p(13, 'hop', 'verb')];
  for (let r = 0; r < REPEAT; r++) {
    const q = buildFillBlankQuestions([pool[0]], { pool }).questions[0];
    assert.ok(q.options.every((o) => o.id < 10), 'only nouns');
  }
});

// --------------------------------------------------------------------------
// Real data
// --------------------------------------------------------------------------

test('real vocabulary: blankable coverage and well-formed questions', () => {
  const data = JSON.parse(readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8'));
  const words = data.words;
  const unblankable = words.filter((x) => !isBlankable(x));
  const blankable = words.length - unblankable.length;
  // Measured: 871 / 880 (the rest need a data fix — irregular/phrasal-verb forms, compounds).
  assert.ok(blankable >= 871, `blankable ${blankable}/${words.length}; missing: ${unblankable.map((x) => x.word).join(', ')}`);

  for (const x of words) assert.ok(headwordVariants(x.word).length > 0, `variants for ${x.word}`);
  for (const x of words) assert.ok(!/[()/]/.test(displayHeadword(x.word)), `label for ${x.word}`);

  const { questions, skipped } = buildFillBlankQuestions(words, { pool: words });
  assert.equal(questions.length, blankable);
  assert.deepEqual(skipped.map((x) => x.id), unblankable.map((x) => x.id));
  questions.forEach((q) => assertWellFormed(q, 4));
});
