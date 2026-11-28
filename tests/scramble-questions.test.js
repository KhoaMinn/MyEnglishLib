import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { tokenizeSentence, scrambleTokens } from '../js/core/session/scramble-questions.js';

// Reference: verbatim copy of the tokenizer that lived in js/engines/scramble.js
// before it moved to js/core/session/scramble-questions.js.
/** Câu → các token (bỏ ngoặc kép và dấu câu cuối câu). */
function legacyTokenizeSentence(sentence) {
  return String(sentence || '')
    .replace(/[“"”]/g, '')
    .replace(/[.?!]$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

const vocab = JSON.parse(readFileSync(new URL('../vocabulary_cambridge_a1_a2.json', import.meta.url), 'utf8'));
const words = Array.isArray(vocab) ? vocab : vocab.words;

const texts = (list) => list.map((t) => t.text);
const toTokens = (list) => list.map((text, i) => ({ uid: `token-${i}`, text }));
const identity = (arr) => [...arr];

test('tokenizer parity with the legacy engine tokenizer on every example_en / example_vi', () => {
  assert.ok(Array.isArray(words) && words.length > 0, 'vocabulary loaded');
  let checked = 0;
  for (const w of words) {
    for (const field of ['example_en', 'example_vi']) {
      if (w[field] === undefined) continue;
      assert.deepEqual(
        tokenizeSentence(w[field]),
        legacyTokenizeSentence(w[field]),
        `id ${w.id} ${field}: ${JSON.stringify(w[field])}`
      );
      checked++;
    }
  }
  assert.ok(checked >= words.length, `checked ${checked} sentences`);
});

test('tokenizer edge cases match the legacy behaviour', () => {
  const cases = [
    'I have a cat.',
    '“Where is it?” she asked!',
    '  spaced   out  words  ',
    'Wait... what?',
    'No end punctuation',
    '',
    null,
    undefined,
    42
  ];
  for (const s of cases) {
    assert.deepEqual(tokenizeSentence(s), legacyTokenizeSentence(s), JSON.stringify(s));
  }
  assert.deepEqual(tokenizeSentence('“Hello,” said Tom.'), ['Hello,', 'said', 'Tom']);
  assert.deepEqual(tokenizeSentence(''), []);
});

test('scrambleTokens never returns the original order with an identity shuffleFn', () => {
  for (const sentence of ['I like cats', 'She goes to school every day', 'a b']) {
    const tokens = toTokens(tokenizeSentence(sentence));
    for (let run = 0; run < 200; run++) {
      const out = scrambleTokens(tokens, { shuffleFn: identity });
      assert.equal(out.length, tokens.length);
      assert.notDeepEqual(texts(out), texts(tokens));
      assert.deepEqual([...texts(out)].sort(), [...texts(tokens)].sort(), 'same multiset of tokens');
      assert.deepEqual(out.map((t) => t.uid).sort(), tokens.map((t) => t.uid).sort(), 'same uids');
    }
  }
});

test('scrambleTokens with maxTries 0 falls back to rotation', () => {
  const tokens = toTokens(['a', 'b', 'c', 'd']);
  let calls = 0;
  const out = scrambleTokens(tokens, { shuffleFn: (a) => { calls++; return a; }, maxTries: 0 });
  assert.equal(calls, 0);
  assert.deepEqual(texts(out), ['b', 'c', 'd', 'a']);
});

test('scrambleTokens retries until the shuffle differs', () => {
  const tokens = toTokens(['a', 'b', 'c']);
  let calls = 0;
  const shuffleFn = (arr) => {
    calls++;
    return calls < 3 ? [...arr] : [...arr].reverse();
  };
  const out = scrambleTokens(tokens, { shuffleFn });
  assert.equal(calls, 3);
  assert.deepEqual(texts(out), ['c', 'b', 'a']);
});

test('scrambleTokens rejects a shuffle that only swaps tokens with equal text', () => {
  // "the cat the" — swapping the two "the" tokens keeps the text order identical.
  const tokens = toTokens(['the', 'cat', 'the']);
  const swapEqual = (arr) => [arr[2], arr[1], arr[0]];
  const out = scrambleTokens(tokens, { shuffleFn: swapEqual });
  assert.notDeepEqual(texts(out), texts(tokens));
});

test('scrambleTokens with the default random shuffle never returns the original order', () => {
  const tokens = toTokens(tokenizeSentence('I am a student'));
  for (let run = 0; run < 500; run++) {
    assert.notDeepEqual(texts(scrambleTokens(tokens)), texts(tokens));
  }
});

test('scrambleTokens: all-identical tokens → copy in the same order', () => {
  const tokens = toTokens(['very', 'very', 'very']);
  const out = scrambleTokens(tokens, { shuffleFn: identity });
  assert.notEqual(out, tokens, 'new array');
  assert.deepEqual(out, tokens);
});

test('scrambleTokens: 2 tokens → always swapped', () => {
  const tokens = toTokens(['Hello', 'world']);
  for (let run = 0; run < 100; run++) {
    assert.deepEqual(texts(scrambleTokens(tokens)), ['world', 'Hello']);
  }
  assert.deepEqual(texts(scrambleTokens(tokens, { shuffleFn: identity })), ['world', 'Hello']);
});

test('scrambleTokens: 0 / 1 tokens and non-arrays → copy, input not mutated', () => {
  assert.deepEqual(scrambleTokens([]), []);
  const one = toTokens(['Hi']);
  const outOne = scrambleTokens(one);
  assert.notEqual(outOne, one);
  assert.deepEqual(outOne, one);
  assert.deepEqual(scrambleTokens(null), []);

  const tokens = toTokens(['a', 'b', 'c', 'd']);
  const snapshot = JSON.parse(JSON.stringify(tokens));
  const mutatingShuffle = (arr) => arr.reverse();
  scrambleTokens(tokens, { shuffleFn: mutatingShuffle });
  assert.deepEqual(tokens, snapshot, 'input array untouched');
});

test('scrambleTokens also accepts plain string tokens', () => {
  const out = scrambleTokens(['x', 'y', 'z'], { shuffleFn: identity });
  assert.notDeepEqual(out, ['x', 'y', 'z']);
  assert.deepEqual([...out].sort(), ['x', 'y', 'z']);
});
