#!/usr/bin/env node
// Vocabulary data check.
//   node scripts/validate-vocab.mjs [path] [--all]
// Default path: ./vocabulary_cambridge_a1_a2.json. Exit code 1 only when ERRORS are found.
// `validateVocabulary(data, { stages })` is pure and exported for tests.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { findBlank as defaultFindBlank } from '../js/core/session/fill-blank-questions.js';
import { tokenizeSentence as defaultTokenize } from '../js/core/session/scramble-questions.js';
import { ROADMAP_STAGES } from '../js/data/roadmap-data.js';

export const MIN_SCRAMBLE_TOKENS = 4;
const DEFAULT_CAP = 10;

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const hasId = (id) => !isBlank(id) && Number.isFinite(Number(id));

/** Short label for a word entry: `#12 "cat"` (index used when the id is missing). */
function label(w, index) {
  const ref = hasId(w?.id) ? `#${w.id}` : `[index ${index}]`;
  return isBlank(w?.word) ? ref : `${ref} "${w.word}"`;
}

function groupBy(entries, keyFn) {
  const groups = new Map();
  entries.forEach(({ w, i }) => {
    const key = keyFn(w);
    if (key === null) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(label(w, i));
  });
  return [...groups.entries()].filter(([, members]) => members.length > 1);
}

/**
 * @param {object} data parsed vocabulary JSON `{ metadata, words }`
 * @param {object} [opts]
 * @param {Array<{stage:number, wordRange:[number,number]}>} [opts.stages] defaults to ROADMAP_STAGES
 * @param {Function} [opts.findBlank] defaults to module A
 * @param {Function} [opts.tokenizeSentence] defaults to module B
 * @returns {{ errors: Check[], warnings: Check[], errorCount: number, warningCount: number, wordCount: number }}
 *   Check = { code, title, items: string[] } — only checks with at least one item are returned.
 */
export function validateVocabulary(data, {
  stages = ROADMAP_STAGES,
  findBlank = defaultFindBlank,
  tokenizeSentence = defaultTokenize
} = {}) {
  const errors = [];
  const warnings = [];
  const add = (list, code, title, items) => { if (items.length) list.push({ code, title, items }); };

  const words = Array.isArray(data?.words) ? data.words : null;
  if (!words) {
    add(errors, 'no-words', '`words` is missing or not an array', ['(file root)']);
    return finish(errors, warnings, 0);
  }
  const entries = words.map((w, i) => ({ w: w ?? {}, i }));

  // ---------- ERRORS ----------
  add(errors, 'missing-id', 'Missing or non-numeric `id`',
    entries.filter(({ w }) => !hasId(w.id)).map(({ w, i }) => label(w, i)));

  add(errors, 'duplicate-id', 'Duplicate `id`',
    groupBy(entries.filter(({ w }) => hasId(w.id)), (w) => String(Number(w.id)))
      .map(([id, members]) => `id ${id}: ${members.join(', ')}`));

  for (const [field, get] of [
    ['word', (w) => w.word],
    ['meaning_vi', (w) => w.meaning_vi],
    ['part_of_speech.abbr', (w) => w.part_of_speech?.abbr]
  ]) {
    add(errors, `missing-${field}`, `Missing \`${field}\``,
      entries.filter(({ w }) => isBlank(get(w))).map(({ w, i }) => label(w, i)));
  }

  const total = data?.metadata?.total_count;
  if (Number(total) !== words.length || isBlank(total)) {
    add(errors, 'total-count', '`metadata.total_count` does not match words.length',
      [`metadata.total_count = ${isBlank(total) ? '(missing)' : total}, words.length = ${words.length}`]);
  }

  const stageList = Array.isArray(stages) ? stages : [];
  const noStage = [];
  const multiStage = [];
  entries.filter(({ w }) => hasId(w.id)).forEach(({ w, i }) => {
    const id = Number(w.id);
    const hits = stageList.filter((s) => Array.isArray(s?.wordRange)
      && id >= Number(s.wordRange[0]) && id <= Number(s.wordRange[1]));
    if (hits.length === 0) noStage.push(label(w, i));
    else if (hits.length > 1) multiStage.push(`${label(w, i)} → stages ${hits.map((s) => s.stage).join(', ')}`);
  });
  add(errors, 'id-no-stage', 'id not covered by any roadmap stage range', noStage);
  add(errors, 'id-multi-stage', 'id covered by more than one roadmap stage range', multiStage);

  // ---------- WARNINGS ----------
  add(warnings, 'duplicate-word-pos', 'Same (`word`, `part_of_speech.abbr`) appears more than once',
    groupBy(entries.filter(({ w }) => !isBlank(w.word)),
      (w) => `${norm(w.word)} (${norm(w.part_of_speech?.abbr) || '?'})`)
      .map(([key, members]) => `${key}: ${members.join(', ')}`));

  add(warnings, 'shared-meaning-vi', 'Same `meaning_vi` shared by several words (ambiguous quiz options)',
    groupBy(entries.filter(({ w }) => !isBlank(w.meaning_vi)), (w) => norm(w.meaning_vi))
      .map(([meaning, members]) => `"${meaning}": ${members.join(', ')}`));

  add(warnings, 'missing-example_en', 'Missing `example_en`',
    entries.filter(({ w }) => isBlank(w.example_en)).map(({ w, i }) => label(w, i)));
  add(warnings, 'missing-example_vi', 'Missing `example_vi`',
    entries.filter(({ w }) => isBlank(w.example_vi)).map(({ w, i }) => label(w, i)));

  add(warnings, 'not-blankable', 'Fill-blank: headword not found in `example_en` (findBlank → null)',
    entries.filter(({ w }) => !isBlank(w.example_en) && !isBlank(w.word) && findBlank(w.example_en, w.word) === null)
      .map(({ w, i }) => `${label(w, i)} — ${w.example_en}`));

  for (const field of ['example_en', 'example_vi']) {
    add(warnings, `short-${field}`, `Scramble: \`${field}\` has fewer than ${MIN_SCRAMBLE_TOKENS} tokens`,
      entries.filter(({ w }) => !isBlank(w[field]))
        .map(({ w, i }) => ({ w, i, n: tokenizeSentence(w[field]).length }))
        .filter(({ n }) => n < MIN_SCRAMBLE_TOKENS)
        .map(({ w, i, n }) => `${label(w, i)} (${n} tokens) — ${w[field]}`));
  }

  add(warnings, 'annotated-headword', 'Headword contains parentheses or slashes (informational)',
    entries.filter(({ w }) => /[()/]/.test(String(w.word ?? ''))).map(({ w, i }) => label(w, i)));

  return finish(errors, warnings, words.length);
}

function finish(errors, warnings, wordCount) {
  const count = (list) => list.reduce((n, c) => n + c.items.length, 0);
  return { errors, warnings, errorCount: count(errors), warningCount: count(warnings), wordCount };
}

/** Human-readable report. `all: false` caps each list at `cap` lines. */
export function formatReport(result, { all = false, cap = DEFAULT_CAP, source = '' } = {}) {
  const lines = [];
  lines.push(`Vocabulary check${source ? `: ${source}` : ''} (${result.wordCount} words)`);
  let truncated = false;
  for (const [heading, list, n] of [
    ['ERRORS', result.errors, result.errorCount],
    ['WARNINGS', result.warnings, result.warningCount]
  ]) {
    lines.push('', `${heading} (${n})`);
    if (!list.length) { lines.push('  none'); continue; }
    for (const check of list) {
      lines.push(`  [${check.code}] ${check.title}: ${check.items.length}`);
      const shown = all ? check.items : check.items.slice(0, cap);
      shown.forEach((item) => lines.push(`    - ${item}`));
      if (shown.length < check.items.length) {
        truncated = true;
        lines.push(`    … and ${check.items.length - shown.length} more`);
      }
    }
  }
  lines.push('', `Summary: ${result.errorCount} error(s), ${result.warningCount} warning(s).`);
  if (truncated) lines.push('Some lists were shortened; run with --all to print everything.');
  return lines.join('\n');
}

/** Bộ từ app đọc: A1/A2 + A2 Nâng Cao (mở sau Món Quà Bí Ẩn). Kiểm tra chung để id và chữ không trùng giữa hai file. */
export const DEFAULT_FILES = ['vocabulary_cambridge_a1_a2.json', 'vocabulary_a2_advance.json'];

/** Chữ tiếng Anh so trùng: chữ thường, mỗi biến thể "a/b" một mục. */
const headwordKeys = (word) => {
  const w = String(word ?? '').toLowerCase();
  // "wake (up)" → "wake" và "wake up"; "stair(s)" → "stair" và "stairs"
  const forms = [w.replace(/\(.*?\)/g, ''), w.replace(/[()]/g, '')];
  return [...new Set(forms.flatMap((f) => f.split('/')).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))];
};

/**
 * Gộp nhiều file từ vựng thành một `{ metadata, words }` để validateVocabulary kiểm tra chung
 * (total_count = tổng total_count từng file) + danh sách chữ trùng giữa các file.
 * @param {Array<{ name: string, data: object }>} files
 * @returns {{ data: object, crossDuplicates: string[] }}
 */
export function combineVocabularyFiles(files) {
  const words = [];
  let total = 0;
  const owner = new Map();
  const crossDuplicates = [];
  for (const { name, data } of files) {
    const list = Array.isArray(data?.words) ? data.words : [];
    total += Number(data?.metadata?.total_count ?? NaN);
    const seenHere = new Set();
    for (const w of list) {
      for (const key of headwordKeys(w?.word)) {
        const prev = owner.get(key);
        if (prev && prev.name !== name && !seenHere.has(key)) crossDuplicates.push(`"${key}": ${prev.label} (${prev.name}), #${w?.id} (${name})`);
        if (!prev) owner.set(key, { name, label: `#${w?.id}` });
        seenHere.add(key);
      }
      words.push(w);
    }
  }
  return { data: { metadata: { total_count: Number.isFinite(total) ? total : undefined }, words }, crossDuplicates };
}

function main(argv) {
  const all = argv.includes('--all');
  const given = argv.filter((a) => !a.startsWith('--'));
  const names = given.length ? given : DEFAULT_FILES;
  const files = [];
  for (const name of names) {
    const file = resolve(name);
    try {
      files.push({ name, data: JSON.parse(readFileSync(file, 'utf8')) });
    } catch (err) {
      console.error(`ERROR: cannot read/parse ${file}: ${err.message}`);
      return 1;
    }
  }
  const { data, crossDuplicates } = combineVocabularyFiles(files);
  const result = validateVocabulary(data);
  if (crossDuplicates.length) {
    result.errors.push({ code: 'cross-file-word', title: 'Same English headword in two vocabulary files', items: crossDuplicates });
    result.errorCount += crossDuplicates.length;
  }
  console.log(formatReport(result, { all, source: names.join(' + ') }));
  return result.errorCount > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
