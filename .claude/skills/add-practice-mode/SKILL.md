---
name: add-practice-mode
description: Use when adding a new exercise type to test.html (for example listening-typing), or changing how quiz, scramble or fill-blank engines plug into the practice flow.
---

# Add a practice mode

One page (`test.html` + `js/pages/test-page.js`) runs every mode. A mode is a question builder + an engine + a result mapping + wiring. Copy `quiz.js` as the reference engine. Word Rain is a different game (no session, no restore); do not copy it.

## 1. Question builder (pure)

`js/core/session/<mode>-questions.js`, plus `tests/<mode>-questions.test.js`.
- Runs in plain Node: import only `js/utils/*`.
- Every question has a numeric `targetId` (`createPracticeSession` throws otherwise).
- Saved questions are JSON-safe and hold ids plus the few strings the UI needs (see `toSessionQuestion` in `quiz.js`, `slimItem` in `fill-blank.js`). Hydrate word objects from `wordsById` on restore.

## 2. Engine

`js/engines/<mode>.js`, one class:
- `new Engine(container, { onComplete, onReconfigure, onStateChange, recorder = storageRecorder })`
- `start({ words, count, mode, fallbackWords, meta })`: dedupe the pool, store `poolIds` / `fallbackIds` / `count` / `mode` in session `config`, build questions, `createPracticeSession({ kind, questions, meta, config, recorder })`, render, call `onStateChange`.
- `getState()` → `{ v: 2, kind, session: session.getState(), view: {} }` (`null` before start).
- `restore(state, { wordsById })` → `false` for wrong `v`/`kind`, bad session, a missing word or an old question shape; otherwise rebuild pool from `config`, render (a finished session renders `session.finish()`, nothing re-recorded), return `true`.
- Answer with `session.answer(correct, payload, details)`; advance with `session.next()`; finish with `session.finish()` then `onComplete(result)`.
- Retry: targets from `session.wrongAnswers()`, `launch(..., session.retryMeta(), session.config)`. Restart: shuffle the original pool, take `resolveCount(config.count, pool.length)`, `session.restartMeta()`.
- `recorder` is the only route to storage. Import `storageRecorder` as the default, nothing else from `core/storage.js` or `core/auth.js`.
- Render only inside `container`; keep presentation in CSS files.

## 3. Result screen

`renderResultScreen(container, input, { retryWrong, restart, reconfigure })` with `input`:
`{ kind, score, total, isCheckpoint, isRetry, stageId, checkpoint, wrongItems, restartCount }`.
- `wrongItems[]`: `{ wordId, word, pos, meaning, picked, speakText }` (`picked` = what the learner chose or typed, `''` if none; `speakText` = text for the speaker button).
- `restartCount` = `resolveCount(config.count, pool.length)`.
- A sentence-style mode needs its `kind` added in `resultLayout` (list title, unit, `pickedLabel`) and a case in `tests/result-screen.test.js`. Wording lives there, not in the engine.

## 4. Wire up

- `js/core/practice/setup.js`: add to `PRACTICE_TYPES`; add cases in `modeLabel` and `scopeBadgeText` (the fallthrough text is Fill-Blank's); add a filter in `selectWords` if the mode needs special words (scramble needs `example_en`/`example_vi`).
- `test.html`: a `.setup-type` button `data-type="<mode>"` in `#setupTestTypeGroup` (copy a sibling; add the screen shot to `SHOTS` in `scripts/e2e/practice-shots.mjs` and run it to create `images/practice/<mode>.png`), a `<div id="<mode>Container" style="display: none;">` beside the others, a `<link>` for new CSS (outside the `shell:` regions).
- `js/pages/test-page.js`: `submodesConfig`; `boxIds` and `engines` in `mountEngine`; the container id lists in `startTest` and `showSetupView`; the `unit` text in `renderStageOptions`.
- No `?v=` on scripts or CSS. Add an entry to an ADR or GLOSSARY if the repo has one (none exist yet).

## 5. Tests

Builder (ids, `targetId`, JSON round-trip, `count` 'all' and larger than the pool); session through its interface with an in-memory recorder (copy `createMemoryRecorder` from `tests/practice-session.test.js`); `parseSetup`, `resolveCount`, `scopeBadgeText` and `setupToSearch` for the new type in `tests/practice-setup.test.js`; result layout.

## 6. UI

Read `docs/ui-style-guide.md`. One border layer per block (§4.4). Pass checklist §8: tokens, `dusty-rose` / `ocean` / `chamomile` themes, 3D buttons, no inline `style=""`. Check at 390px and at 1280px.

## 7. Verify

`npm test` and `npm run shell:check`, then the `verify-in-browser` skill: play a full round, reload mid-question (restore), finish, "Ôn lại từ sai", "Làm lại".

## Past mistakes

- Copy-pasting a whole page per mode: add a type to `test.html`.
- An engine importing `storage` or `auth`: go through `recorder`.
- Saving full word objects in session state: save ids plus slim strings.
- Forgetting `count: 'all'`: resolve it with `resolveCount`, in `start` and `restart`.
- Toggling the top bar inside the engine: `test-page.js` owns it via `onStateChange`.
