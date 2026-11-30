---
name: verify-in-browser
description: Use after changing any page, engine, component or CSS; to check a UI flow works in a real browser.
---

# Verify in a real browser

Tests (`npm test`) cover rules, not rendering. A UI change is done when a headless browser has run it.

## Steps

1. `npm run e2e` runs `scripts/e2e/smoke.mjs` (17 scenarios, ~45 s): a quiz result and "Ôn lại", b checkpoint fail/bypass, c F5 restore, d scramble check button, e six pages at 1200 and 390 px, f `?stage=`, g flashcard rating into Word Progress and Sổ từ sai, h dictionary search/stage/status filters, i Sổ từ sai run with streak dots and reload restore, j `storage.resetToDefault()` session-key cleanup, k checkpoint pass result screen + F5 keeps it, l scramble result at 390 px, m roadmap stages all open, n header stays on scroll, o flashcard fits one screen, p bottom nav in the raw HTML, q Đổi Thiết Lập Bài mid-game. Every scenario prints PASS or FAIL; exit code 1 on any FAIL. `node scripts/e2e/smoke.mjs c` runs one scenario by its letter.
2. **User pass** on every flow you touched, as a phone user would, in an ad-hoc script with `scripts/e2e/lib.mjs` in the session scratchpad (not the repo). The smoke drives `el.click()`, so it misses what QA kept finding only this way:
   - `b.iphone13()` + `b.tap(sel)` (real touch through hit-testing), and the desktop at 1200 with `b.mouseClick(sel)`.
   - `b.doubleTap(sel)` on every button that re-renders in place (start, rate, answer, next): the second tap must not act on the new screen.
   - F5 mid-flow and on the result screen; open another page then go Back (bfcache).
   - Motion off (`resetStorage({ myenglishlib_motion: 'off' })`) and the palest theme (`resetStorage({ myenglishlib_theme: 'cream-sand' })`).

   A new flow that regressions would hit again: add a scenario to `SCENARIOS` in `smoke.mjs`.

```js
import { launch } from 'file:///<repo>/scripts/e2e/lib.mjs';
const b = await launch();                       // finds Edge/Chrome, starts the server if down
try {
  await b.resetStorage();                       // clean localStorage; pass {key: value} to seed
  await b.open('test.html?type=quiz');
  await b.iphone13();                           // 390x844, DPR 3, touch, iOS UA (after open)
  await b.waitUntil(`document.querySelector('#setupTestStage option')?.textContent.includes('(')`);
  await b.tap('#btnStartTest');                 // real touch, not el.click()
  await b.waitFor('.quiz-option-btn');          // wait for the thing itself, not a sleep
  console.log(await b.text('.quiz-progress-text'), b.errors());
  await b.shot('my-check');                     // -> scripts/e2e/out/my-check.png
  await b.iphone13(false); await b.shot('my-check-1200');
} finally { await b.close(); }                  // kills browser, deletes profile
```

   Helpers: `ev(body)` (async function body, `return` JSON), `waitUntil(expr)`, `count`, `text`, `storage(key)`, `hscroll()`, `errors()`, `iphone13(on)`, `tap`, `doubleTap`, `mouseClick`, `type(text)`, `mobile(on)` (390 px without touch). Set `BROWSER_PATH` when no Edge/Chrome is auto-found. In a git worktree, `E2E_PORT=5181 node …` serves that checkout on its own port (5173 may already serve the main checkout).

## Not covered by `npm run e2e`

- Anything needing a login or Firestore (sync, leaderboard data, real logout button), cloud merge.
- Word-rain and duel games (real-time; only the Sổ từ sai quiz format is driven).
- Motion: on by default (the in-app "Chuyển Động Mượt" toggle, not the OS setting). Seed `resetStorage({ myenglishlib_motion: 'off' })` to check the motion-off path. Question changes use View Transitions, so the new question renders a frame later: wait for it. Particles fade fast: screenshot ~100 ms after the click.
- Audio playback (`audioPlayer.speak` is never asserted), confetti visuals, themes (only the default theme is rendered), the SRS "Ôn Hôm Nay" flashcard stage, fill-blank result screen, checkpoint FAIL result at 390 px, Sổ từ sai counts `20/30/Tất cả`.
- Visual quality: screenshots are saved, but only scenarios l, e check layout by number. Open the PNG yourself.

## A PASS shows

- `errors()` is empty for every page you touched.
- A screenshot at 1200 px and at 390 px, each opened and read (Read the PNG). `hscroll()` fits the viewport.
- The state the flow should leave behind, read back from the DOM or `localStorage`.
- The user pass (step 2) ran on iPhone 13 and desktop for each touched flow: double tap, F5, Back, motion off and `cream-sand` left the same state as a single careful tap.

Never claim a UI works without a screenshot you looked at or a DOM assertion that ran.

## Traps

- `file://` fails (ES modules, CORS). The lib serves `http://127.0.0.1:5173`.
- CDP needs no `--virtual-time-budget`; that flag belongs to `--dump-dom` only.
- Static HTML exists before the page script runs. Wait for rendered content (`.rs-card`, `.quiz-option-btn`, filled `#setupTestStage` option text), then click.
- `open()` keeps localStorage from the previous scenario. Start each scenario with `resetStorage()`.
- The result screen (`.rs-card`) appears only after the last question's Next click.
- Browser-extension and Tracking Prevention console lines are not app errors; `errors()` filters them.
- Do not assert on random content (question order, sentence length): read ids from the saved state (`myenglishlib_active_test`, `myenglishlib_active_mistake_practice`) or assert on structure. Scenario l checks that rows span the full width, not a pixel height (a long sentence is legitimately 240 px).
- A perfect result screen renders `.rs-perfect` instead of `.rs-sub`; select `.rs-sub, .rs-perfect`.
- `await import('./js/...')` inside `b.ev()` reaches the page's own module instances (storage, loader), so you can read ids or call `storage.*` without touching the DOM.
- A test that cannot fail proves nothing: run a positive control (the passing path flips the state the failing path must not).
