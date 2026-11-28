import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { validateVocabulary, formatReport } from '../scripts/validate-vocab.mjs';

const stages = [
  { stage: 1, wordRange: [1, 3] },
  { stage: 2, wordRange: [4, 6] }
];
// Simple stand-in so these tests don't depend on module A's matching rules.
const findBlank = (sentence, word) => (sentence.toLowerCase().includes(word.toLowerCase()) ? { before: '', answer: word, after: '' } : null);

const pos = (abbr) => ({ abbr, en: abbr, vi: abbr });
const w = (id, word, meaning_vi, extra = {}) => ({
  id, word, meaning_vi, part_of_speech: pos('n'),
  example_en: `I like the ${word} very much.`, example_vi: `Tôi rất thích cái ${meaning_vi} này.`,
  ...extra
});

const clean = () => ({
  metadata: { total_count: 6 },
  words: [w(1, 'cat', 'con mèo'), w(2, 'dog', 'con chó'), w(3, 'bird', 'con chim'),
    w(4, 'fish', 'con cá'), w(5, 'horse', 'con ngựa'), w(6, 'cow', 'con bò')]
});

const run = (data, opts = {}) => validateVocabulary(data, { stages, findBlank, ...opts });
const codes = (list) => list.map((c) => c.code).sort();
const check = (list, code) => list.find((c) => c.code === code);

describe('validateVocabulary', () => {
  test('clean data → no errors, no warnings', () => {
    const r = run(clean());
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.errorCount, 0);
    assert.equal(r.wordCount, 6);
  });

  test('errors: missing/duplicate id, missing fields, total_count, stage coverage', () => {
    const data = clean();
    data.metadata.total_count = 99;
    data.words[1].id = 1;                      // duplicate of #1
    delete data.words[2].id;                   // missing id
    data.words[3].word = '  ';                 // missing word
    delete data.words[4].meaning_vi;           // missing meaning_vi
    data.words[5].part_of_speech = {};         // missing abbr
    data.words.push(w(7, 'ant', 'con kiến'));  // id outside every range
    data.metadata.total_count = 99;
    const r = run(data, { stages: [...stages, { stage: 3, wordRange: [6, 6] }] }); // #6 in two stages
    assert.deepEqual(codes(r.errors), ['duplicate-id', 'id-multi-stage', 'id-no-stage', 'missing-id',
      'missing-meaning_vi', 'missing-part_of_speech.abbr', 'missing-word', 'total-count'].sort());
    assert.match(check(r.errors, 'duplicate-id').items[0], /id 1: #1 "cat", #1 "dog"/);
    assert.deepEqual(check(r.errors, 'id-no-stage').items, ['#7 "ant"']);
    assert.match(check(r.errors, 'id-multi-stage').items[0], /#6 .*stages 2, 3/);
    assert.match(check(r.errors, 'missing-id').items[0], /index 2/);
  });

  test('missing words array is an error', () => {
    assert.equal(run({}).errorCount, 1);
  });

  test('warnings: duplicate word+pos, shared meaning, examples, blank, scramble, annotated', () => {
    const data = clean();
    data.words[1] = w(2, 'Cat', 'con mèo');                        // same word+pos, same meaning as #1
    data.words[2] = w(3, 'blond(e)', 'tóc vàng', { example_en: 'She has blonde hair today.' });
    delete data.words[3].example_en;                                // missing example_en
    data.words[4].example_vi = '';                                  // missing example_vi
    data.words[5].example_en = 'Cows moo.';                         // findBlank null? no: 'cow' ⊂ 'cows' → ok; but < 4 tokens
    const r = run(data);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(codes(r.warnings), ['annotated-headword', 'duplicate-word-pos', 'missing-example_en',
      'missing-example_vi', 'not-blankable', 'shared-meaning-vi', 'short-example_en'].sort());
    assert.match(check(r.warnings, 'duplicate-word-pos').items[0], /^cat \(n\): #1 "cat", #2 "Cat"$/);
    assert.match(check(r.warnings, 'shared-meaning-vi').items[0], /"con mèo": #1 "cat", #2 "Cat"/);
    assert.deepEqual(check(r.warnings, 'not-blankable').items.map((s) => s.split(' — ')[0]), ['#3 "blond(e)"']);
    assert.match(check(r.warnings, 'short-example_en').items[0], /#6 "cow" \(2 tokens\)/);
    assert.deepEqual(check(r.warnings, 'annotated-headword').items, ['#3 "blond(e)"']);
  });

  test('formatReport caps long lists unless all=true', () => {
    const data = { metadata: { total_count: 20 }, words: [] };
    for (let id = 1; id <= 20; id++) data.words.push(w(id, `word${id}`, 'giống nhau'));
    const r = run(data, { stages: [{ stage: 1, wordRange: [1, 20] }] });
    assert.equal(r.warningCount, 1);
    const short = formatReport(r, { cap: 3 });
    assert.match(short, /ERRORS \(0\)\n  none/);
    assert.match(short, /WARNINGS \(1\)/);
    assert.match(short, /#20 "word20"/, 'one group is one line, members are not capped');
    const many = { errors: [], warnings: [{ code: 'x', title: 'X', items: Array.from({ length: 12 }, (_, i) => `item${i}`) }],
      errorCount: 0, warningCount: 12, wordCount: 0 };
    assert.match(formatReport(many, { cap: 5 }), /… and 7 more/);
    assert.doesNotMatch(formatReport(many, { all: true }), /more/);
    assert.match(formatReport(many, { all: true }), /item11/);
  });
});
