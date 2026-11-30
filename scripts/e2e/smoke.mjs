// End-to-end smoke in a real headless browser: npm run e2e  (exit code 1 on any FAIL).
// Screenshots land in scripts/e2e/out/. Add scenarios to the list at the bottom.
import { launch } from './lib.mjs';

const ACTIVE = 'myenglishlib_active_test';
const STAGES = 'myenglishlib_stages_progress';

// Per quiz type: selector that proves a question is rendered, and the "next" button.
const TYPES = {
  quiz: { question: '.quiz-option-btn', next: '#btnQuizNext' },
  'fill-blank': { question: '.fill-blank-option-btn', next: '#btnNextQuestion' },
  scramble: { question: '#scrambleWordBank .word-chip', next: '#btnCheckAnswer' },
};

const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const S = `JSON.parse(localStorage.getItem('${ACTIVE}')).engineState.session`; // page-side expression
const session = (b) => b.ev(`return ${S}`);

async function startTest(b, query, { count } = {}) {
  const type = new URLSearchParams(query).get('type') || 'quiz';
  await b.open(`test.html?${query}`);
  // #btnStartTest is static HTML; the page is ready once vocab loaded and the stage select shows word counts.
  await b.waitUntil(`document.querySelector('#setupTestStage option')?.textContent.includes('(')`, 'test page ready');
  if (count) await b.click(`#setupTestCountGroup [data-count="${count}"]`);
  await b.click('#btnStartTest');
  await b.waitFor(TYPES[type].question);
  return type;
}

/** Answer the current question; `correct` picks the right option (scramble: right word order). */
async function answer(b, type, correct) {
  const idx = (await session(b)).index;
  if (type === 'quiz') {
    await b.ev(`const s=${S}, q=s.questions[s.index];
      const sel='.quiz-option-btn[data-id="'+q.correctOptionId+'"]'; const e=document.querySelector(${correct} ? sel : '.quiz-option-btn:not([data-id="'+q.correctOptionId+'"])'); e.click();`);
  } else if (type === 'fill-blank') {
    await b.ev(`const s=${S}, q=s.questions[s.index];
      const sel='.fill-blank-option-btn[data-option-id="'+q.correctOptionId+'"]'; document.querySelector(${correct} ? sel : '.fill-blank-option-btn:not([data-option-id="'+q.correctOptionId+'"])').click();`);
  } else {
    await b.ev(`const s=${S}, q=s.questions[s.index];
      const norm = (t) => t.replace(/[“"”]/g,'').replace(/[.?!]$/,'').trim();
      const target = norm(q.type==='vi_to_en' ? q.example_en : q.example_vi);
      let toks = target.split(' ').filter(Boolean);
      if (!${correct}) { toks = toks.slice().reverse(); if (toks.join(' ')===target) toks.push(toks.shift()); }
      for (const t of toks) {
        const chip=[...document.querySelectorAll('#scrambleWordBank .word-chip:not(.is-used)')].find(c=>c.textContent.trim()===t);
        if (!chip) throw new Error('scramble chip missing: '+t);
        chip.click(); await new Promise(r=>setTimeout(r,20));
      }
      document.querySelector('#btnCheckAnswer').click();`);
  }
  await b.waitUntil(`JSON.parse(localStorage.getItem('${ACTIVE}')).engineState.session.answers[${idx}]`, `answer ${idx} saved`);
}

/** Click Next (scramble: the same button turns into Next) and wait for the next question or the result card. */
async function next(b, type) {
  const idx = (await session(b)).index;
  await b.click(TYPES[type].next);
  await b.waitUntil(`document.querySelector('.rs-card') || JSON.parse(localStorage.getItem('${ACTIVE}'))?.engineState.session.index > ${idx}`, `question after ${idx}`);
}

async function playAll(b, type, correctAt) {
  const n = (await session(b)).questions.length;
  for (let i = 0; i < n; i++) { await answer(b, type, correctAt(i)); await next(b, type); }
  await b.waitFor('.rs-card');
  return n;
}

const retryLabel = (b) => b.text('[data-rs-id="retry-wrong"]');

// ---- scenarios -----------------------------------------------------------------

async function quizResultRetry(b) {
  await b.resetStorage();
  const type = await startTest(b, 'type=quiz', { count: 10 });
  const wrong = 4;
  await playAll(b, type, (i) => i >= wrong); // first 4 wrong
  await b.shot('a-result');
  assert((await b.count('.rs-score')) === 1, 'result screen should show exactly one .rs-score');
  const label = await retryLabel(b);
  assert(label && label.includes(`Ôn Lại ${wrong} `), `retry button label "${label}" does not say Ôn Lại ${wrong}`);
  await b.click('[data-rs-id="retry-wrong"]');
  await b.waitFor('.quiz-option-btn');
  const progress = await b.text('.quiz-progress-text');
  assert(new RegExp(`/\\s*${wrong}\\b`).test(progress), `retry started with "${progress}", expected ${wrong} questions`);
  return `${wrong} wrong -> retry of ${wrong} (${progress})`;
}

/** Stages 1-2 done, stage 3 open: the state a stage 3 checkpoint starts from. */
const stage3Seed = () => {
  const stages = {};
  for (let i = 1; i <= 3; i++) stages[i] = { completed: i < 3, bestScore: i < 3 ? 90 : 0, attempts: i < 3 ? 1 : 0 };
  return { [STAGES]: stages };
};

/** Fresh storage, play the stage 3 quiz checkpoint to the result screen; `correct(i)` picks each answer. */
async function playStage3Checkpoint(b, correct) {
  await b.resetStorage(stage3Seed());
  const type = await startTest(b, 'type=quiz&mode=checkpoint&stage=3');
  await playAll(b, type, correct);
  return type;
}

async function checkpointBypass(b) {
  // Positive control: a passed checkpoint must complete stage 3, or the assertions below prove nothing.
  const type = await playStage3Checkpoint(b, () => true);
  assert((await b.storage(STAGES))?.['3']?.completed, 'control: passing the stage 3 checkpoint did not complete stage 3');
  await playStage3Checkpoint(b, () => false);
  await b.shot('b-fail');
  let st = await b.storage(STAGES);
  assert(!st?.['3']?.completed, 'stage 3 completed after a failed checkpoint');
  await b.click('[data-rs-id="retry-wrong"]');
  await b.waitFor('.quiz-option-btn');
  await b.waitUntil(`document.querySelector('.quiz-progress-text')`, 'retry progress');
  await playAll(b, type, () => true);
  await b.shot('b-retry');
  st = await b.storage(STAGES);
  assert(!st?.['3']?.completed, 'stage 3 marked completed by a retry-wrong pass');
  return 'failed checkpoint + all-correct retry leaves stage 3 not completed';
}

const SIG = `
  const st = JSON.parse(localStorage.getItem('${ACTIVE}')).engineState.session;
  const hdr = [...document.querySelectorAll('.quiz-progress-text,.quiz-score-text,.scramble-progress-count')].map(e=>e.textContent.trim()).join('|')
    || document.querySelector('.fill-blank-wrapper > div')?.innerText.replace(/ +/g,' ');
  return JSON.stringify({
    idx: st.index, ans: st.answers.map(a=>a?(a.correct?'C':'W'):'-').join(''), hdr,
    sent: document.querySelector('.quiz-target-word,.scramble-source-sentence,.fill-blank-sentence')?.textContent.replace(/ +/g,' ').trim(),
    tray: [...document.querySelectorAll('#scrambleAnswerTray .scramble-slot')].map(s=>s.textContent.trim()).join('|'),
    answered: !!document.querySelector('.quiz-option-btn.correct,.fill-blank-option-btn.correct,#scrambleActionBar.is-correct,#scrambleActionBar.is-incorrect'),
  });`;

async function restoreMidQuiz(b) {
  const done = [];
  for (const type of Object.keys(TYPES)) {
    await b.resetStorage();
    await startTest(b, `type=${type}`);
    await answer(b, type, false); await next(b, type);
    await answer(b, type, true); await next(b, type);
    const before = await b.ev(SIG);
    assert(JSON.parse(before).idx === 2, `${type}: expected to be on question 3, got ${before}`);
    await b.reload(); await b.waitFor(TYPES[type].question);
    let after = await b.ev(SIG);
    assert(after === before, `${type}: restore differs\n  before ${before}\n  after  ${after}`);
    await answer(b, type, false); // answered-but-not-advanced state
    const answeredBefore = await b.ev(SIG);
    await b.reload(); await b.waitFor(TYPES[type].question);
    after = await b.ev(SIG);
    assert(after === answeredBefore, `${type}: answered-state restore differs\n  before ${answeredBefore}\n  after  ${after}`);
    assert(!b.errors().length, `${type}: console errors ${b.errors().join(' / ')}`);
    done.push(type);
  }
  await b.shot('c-scramble-restored');
  return `${done.join(', ')} restored at Q3, before and after answering`;
}

async function scrambleCheckDisabled(b) {
  await b.resetStorage();
  await startTest(b, 'type=scramble');
  const info = () => b.ev(`return {slots: document.querySelectorAll('#scrambleAnswerTray .scramble-slot').length,
    filled: document.querySelectorAll('#scrambleAnswerTray .scramble-slot.is-filled').length, disabled: document.querySelector('#btnCheckAnswer').disabled}`);
  const first = await info();
  assert(first.slots > 1 && first.disabled, `check button should start disabled (slots ${first.slots}, disabled ${first.disabled})`);
  for (let i = 1; i <= first.slots; i++) {
    await b.ev(`document.querySelector('#scrambleWordBank .word-chip:not(.is-used)').click()`);
    await b.waitUntil(`document.querySelectorAll('#scrambleAnswerTray .scramble-slot.is-filled').length === ${i}`, `${i} slots filled`);
    const x = await info();
    assert(x.disabled === (i < x.slots), `with ${i}/${x.slots} filled, disabled=${x.disabled}`);
  }
  return `disabled until ${first.slots}/${first.slots} slots filled`;
}

// [name, url, selector proving the page rendered]
const PAGES = [
  ['index', 'index.html', '.roadmap-stage-card'],
  ['dictionary', 'dictionary.html', '#vocabGrid > *'],
  ['flashcard', 'flashcard.html', '#flashcardElement'],
  ['test', 'test.html', '#btnStartTest'],
  ['mistakes', 'mistakes.html', '#mistakeCountText'],
  ['leaderboard', 'leaderboard.html', '#leaderboardSection'],
];

async function pagesLoad(b) {
  const problems = [];
  await b.resetStorage();
  for (const [name, url, ready] of PAGES) {
    await b.mobile(false);
    await b.open(url);
    await b.waitFor(ready);
    await b.sleep(300); // late module errors
    await b.shot(`e-${name}-1200`);
    const errs = b.errors();
    if (errs.length) problems.push(`${name}: ${errs.join(' / ').slice(0, 200)}`);
    await b.mobile(true);
    const [sw, iw] = await b.hscroll();
    await b.shot(`e-${name}-390`);
    if (sw > iw) {
      const off = await b.ev(`const w=innerWidth; return [...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>w+1).slice(0,3).map(e=>e.tagName+'.'+e.className)`);
      problems.push(`${name}: horizontal scroll at 390px (${sw}>${iw}) ${off.join(', ')}`);
    }
  }
  await b.mobile(false);
  assert(!problems.length, problems.join(' | '));
  return `${PAGES.length} pages: no console errors, no horizontal scroll at 390px`;
}

/** Stage locking is gone: every stage is open, one stage is marked "Tiếp Theo", no toggle button. */
async function roadmapAllOpen(b) {
  await b.resetStorage();
  await b.open('index.html');
  await b.waitFor('.roadmap-stage-card');
  const r = await b.ev(`
    const cards = [...document.querySelectorAll('.roadmap-stage-card:not(.mystery-stage-card)')];
    const links = cards.flatMap(c => [...c.querySelectorAll('.stage-actions-row a')]);
    return {
      cards: cards.length,
      badHref: links.filter(a => !a.getAttribute('href') || a.getAttribute('href') === '#').length,
      disabled: document.querySelectorAll('[aria-disabled="true"], .roadmap-stage-card.locked, .stage-locked-badge').length,
      toggle: document.querySelectorAll('#btnToggleUnlockAll, .unlock-toggle-btn, .roadmap-controls-bar').length,
      nextOn: [...document.querySelectorAll('.stage-next-badge')].map(e => e.closest('.roadmap-stage-card').id)
    };`);
  await b.shot('m-roadmap');
  assert(r.cards === 10, `expected 10 stage cards, got ${r.cards}`);
  assert(r.badHref === 0, `${r.badHref} stage links without a real href`);
  assert(r.disabled === 0 && r.toggle === 0, `lock UI still present: ${JSON.stringify(r)}`);
  assert(r.nextOn.length === 1 && r.nextOn[0] === 'stage-1', `"Tiếp Theo" should mark stage-1 only, got ${r.nextOn}`);
  assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);
  return '10 stages all linked, no lock UI or toggle, "Tiếp Theo" on stage 1';
}

/** The header stays at the top of the viewport while scrolling (desktop and 390px). */
async function stickyHeader(b) {
  const tested = [];
  for (const mobile of [false, true]) {
    await b.mobile(mobile);
    for (const [name, url, ready] of PAGES) {
      await b.open(url);
      await b.waitFor(ready);
      const r = await b.ev(`
        const max = document.documentElement.scrollHeight - innerHeight;
        if (max < 300) return { skip: true };
        window.scrollTo(0, Math.min(max, 800));
        await new Promise(r => setTimeout(r, 150));
        const h = document.querySelector('.mochi-header').getBoundingClientRect();
        return { top: Math.round(h.top), bottom: Math.round(h.bottom), y: Math.round(scrollY) };`);
      if (r.skip) continue;
      assert(r.y > 100, `${name}: could not scroll (y=${r.y})`);
      assert(r.top === 0 && r.bottom > 30, `${name}${mobile ? ' (390px)' : ''}: header not pinned, top=${r.top} bottom=${r.bottom} after scrolling ${r.y}px`);
      tested.push(name + (mobile ? '@390' : ''));
    }
  }
  await b.mobile(false);
  assert(tested.some(t => t.startsWith('index')) && tested.some(t => t.startsWith('dictionary')), `too few scrollable pages tested: ${tested}`);
  return `header pinned at top after scrolling on ${tested.length} page views`;
}

// ---- no-scroll layout: every action visible without scrolling --------------------------
//
// Spec ("compact, no scrolling to act"): with the page at scrollY=0, every selector listed for a
// state must sit fully inside the visible area: below the sticky header (automatic) and above the
// phone bottom nav. Required viewports are a laptop (1366x650) and a phone (390x700); the smaller
// ones (1280x560, 360x600) are best-effort and only reported.
const FIT_REQUIRED = [['laptop 1366x650', 1366, 650, false], ['phone 390x700', 390, 700, true]];
const FIT_BEST_EFFORT = [['laptop 1280x560', 1280, 560, false], ['phone 360x600', 360, 600, true]];

async function fitState(b, label, selectors) {
  const fails = [], soft = [];
  for (const [vpName, w, h, mobile] of [...FIT_REQUIRED, ...FIT_BEST_EFFORT]) {
    await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await b.ev('window.scrollTo(0,0); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
    const r = await b.ev(`
      const nav = document.querySelector('.header-nav-mobile-bottom');
      const navTop = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().top : innerHeight;
      const limit = Math.min(innerHeight, navTop);
      const bad = [];
      for (const sel of ${JSON.stringify(selectors)}) {
        const els = [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().height > 0);
        if (!els.length) { bad.push(sel + ' (missing)'); continue; }
        for (const e of els) { const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > limit + 1) { bad.push(sel + ' bottom=' + Math.round(r.bottom) + '>' + Math.round(limit)); break; } }
      }
      return bad;`);
    const required = FIT_REQUIRED.some(v => v[0] === vpName);
    if (r.length) (required ? fails : soft).push(`${label} @${vpName}: ${r.join(', ')}`);
  }
  return { fails, soft };
}

async function fitsWithoutScrolling(b) {
  const fails = [], soft = [];
  const add = (r) => { fails.push(...r.fails); soft.push(...r.soft); };

  // flashcard: front, then back (rating buttons appear after the flip)
  await b.resetStorage();
  await b.open('flashcard.html?stage=1');
  await b.waitFor('#flashcardElement');
  await b.sleep(400);
  add(await fitState(b, 'flashcard front', ['.flashcard-controls-panel', '#flashcardElement', '#btnPrevCard', '#btnNextCard']));
  await b.ev("document.querySelector('#flashcardElement').click()");
  await b.waitFor('#btnSrsRemembered');
  await b.sleep(400);
  add(await fitState(b, 'flashcard back', ['#flashcardElement', '#btnSrsForgot', '#btnSrsRemembered', '#btnPrevCard', '#btnNextCard']));

  await b.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  const note = soft.length ? ` | best-effort misses: ${soft.length}` : '';
  assert(!fails.length, fails.length + ' misses: ' + fails.join(' ; ').slice(0, 1500) + note);
  return 'flashcard: every action visible without scrolling on laptop and phone' + note;
}

/** "Đổi Thiết Lập Bài" giữa lượt Ghép Cặp / Mưa Từ về được màn thiết lập (engine.destroy không ném lỗi) và chơi lại được. */
async function gameReconfigure(b) {
  const notes = [];
  for (const type of ['match', 'word-rain']) {
    await b.resetStorage({ myenglishlib_motion: 'off' });
    await b.open(`test.html?type=${type}`);
    // #btnStartTest is static HTML: wait until the page script has loaded vocab and wired the setup, else the click is lost
    await b.waitUntil(`document.querySelector('#setupTestStage option')?.textContent.includes('(')`, 'test page ready');
    await b.ev(`document.querySelector('.setup-type[data-type="${type}"]')?.click(); return 1;`);
    await b.click('#btnStartTest');
    const playing = type === 'match' ? '.mg-card' : '.wr-board';
    await b.waitFor(playing);
    await b.click('#btnReconfigTest');
    // Đang chơi (Ghép Cặp ngay từ đầu; Mưa Từ sau đếm ngược) → hỏi "Hủy Bài Đang Làm?" trước
    const modalUp = `document.getElementById('appNotificationModal')?.style.display === 'flex'`;
    const setupUp = `getComputedStyle(document.getElementById('testSetupView')).display === 'block'`;
    await b.waitUntil(`${modalUp} || ${setupUp}`, `${type}: confirm or setup`);
    const asked = await b.ev(`return ${modalUp};`);
    if (type === 'match') assert(asked, 'match: no confirm before dropping a running round');
    if (asked) await b.click('#btnAppNotificationPrimary');
    notes.push(`${type}${asked ? ' (asked)' : ''}`);
    await b.waitUntil(setupUp, `${type}: back to setup`);
    const left = await b.ev(`return !!document.querySelector('${playing}');`);
    assert(!left, `${type}: game view still mounted after Đổi Thiết Lập Bài`);
    await b.click('#btnStartTest');
    await b.waitFor(playing);
    assert(!b.errors().length, `${type}: console errors ${b.errors().join(' / ')}`);
  }
  return `${notes.join(', ')}: Đổi Thiết Lập Bài mid-game -> confirm -> setup, start again works, no errors`;
}

/** The phone bottom nav ships in the HTML (not injected by JS), so it never vanishes and reappears between pages. */
async function bottomNavInHtml(b) {
  await b.resetStorage();
  await b.open('index.html');
  const r = await b.ev(`
    const out = [];
    for (const [, url] of ${JSON.stringify(PAGES)}) {
      const html = await (await fetch(url)).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const nav = doc.querySelectorAll('nav.header-nav-mobile-bottom');
      const links = [...doc.querySelectorAll('nav.header-nav-mobile-bottom a')].map(a => a.getAttribute('href'));
      const active = [...doc.querySelectorAll('nav.header-nav-mobile-bottom a.active')].map(a => a.getAttribute('href'));
      out.push({ url, navs: nav.length, links: links.length, active: active.join(','), scripts: doc.querySelectorAll('script[src*="navbar"]').length });
    }
    return out;`);
  for (const p of r) {
    assert(p.navs === 1 && p.links === 6, `${p.url}: expected 1 bottom nav with 6 links in raw HTML, got ${p.navs}/${p.links}`);
    assert(p.active === p.url, `${p.url}: active bottom-nav link "${p.active}"`);
    assert(p.scripts === 0, `${p.url}: navbar.js should be gone`);
  }
  await b.mobile(true);
  await b.open('dictionary.html');
  await b.waitFor('.header-nav-mobile-bottom');
  const vis = await b.ev("const r = document.querySelector('.header-nav-mobile-bottom').getBoundingClientRect(); return [Math.round(r.bottom), innerHeight, Math.round(r.height)]");
  await b.shot('p-bottom-nav');
  await b.mobile(false);
  assert(vis[0] === vis[1] && vis[2] >= 60, `bottom nav not pinned at the bottom: ${vis}`);
  return `bottom nav is in the raw HTML of ${r.length} pages with the right active tab; pinned at the bottom on phone`;
}

async function stageQueryParam(b) {
  await b.resetStorage();
  await b.open('test.html?type=quiz&stage=3');
  await b.waitUntil(`document.querySelector('#setupTestStage')?.value === '3'`, 'stage select value 3');
  return 'stage select shows 3';
}

// ---- word progress: flashcard, dictionary, mistakes ------------------------------

const WP = 'myenglishlib_word_progress';
const MISTAKE_RUN = 'myenglishlib_active_mistake_practice';
const DAY = 24 * 60 * 60 * 1000;

/** A Word Progress record as the app stores it (policy: view -> learning box 1, due in 1 day). */
const wpRecord = (o = {}) => ({
  status: 'learning', box: 1, dueAt: Date.now() + DAY, correctCount: 0, wrongCount: 0, consecutiveCorrect: 0,
  lastReviewedAt: Date.now(), lastWrongAt: null, firstLearnedAt: Date.now(), resolvedManually: false, ...o
});

/** First `n` words (id + word) of a stage, read through the app's own loader on the current page. */
const stageWords = (b, stage, n) => b.ev(`
  const { getVocabularyWords } = await import('./js/utils/data-loader.js');
  const { wordsInStage } = await import('./js/core/practice/stages.js');
  return wordsInStage(await getVocabularyWords(), ${stage}).slice(0, ${n}).map(w => ({ id: w.id, word: w.word }));`);

async function flashcardRating(b) {
  await b.resetStorage();
  await b.open('flashcard.html');
  await b.waitFor('.flashcard-big-word');
  const [w0, w1, w2, w3, w4] = await stageWords(b, 1, 5);
  const bigWord = () => b.text('.flashcard-big-word');
  const rec = async (w) => (await b.storage(WP))?.[w.id];
  const flipAndRate = async (btn, nextWord) => {
    await b.click('#flashcardElement');
    await b.waitFor('.card-flipper.flipped');
    await b.click(btn);
    await b.waitUntil(`document.querySelector('.flashcard-big-word')?.textContent.trim() === ${JSON.stringify(nextWord.word)}`, `card "${nextWord.word}"`);
    await b.sleep(350); // rating is ignored for 300 ms after a card change (double-tap guard in flashcard.js)
  };

  assert(await bigWord() === w0.word, `first card is "${await bigWord()}", expected "${w0.word}"`);
  let r = await rec(w0);
  assert(r === undefined, `an unflipped card must record nothing, got ${JSON.stringify(r)}`);
  await b.click('#flashcardElement');
  await b.waitFor('.card-flipper.flipped');
  r = await rec(w0);
  assert(r?.status === 'learning' && r.box === 1 && r.correctCount === 0 && r.wrongCount === 0,
    `flipping a card should give learning/box 1, got ${JSON.stringify(r)}`);
  await b.click('#flashcardElement'); // back to the front: flipAndRate flips again (no second 'view')
  await b.waitUntil("!document.querySelector('.card-flipper.flipped')", 'card back on its front');

  await flipAndRate('#btnSrsRemembered', w1); // Đã Nhớ on a word that is not due yet
  r = await rec(w0);
  assert(r.correctCount === 1 && r.consecutiveCorrect === 1 && r.wrongCount === 0, `Đã nhớ: ${JSON.stringify(r)}`);
  assert(r.status === 'learning' && r.box === 1, `Đã nhớ before the due date must not promote, got ${r.status}/box ${r.box}`);

  await flipAndRate('#btnSrsForgot', w2); // Chưa Nhớ
  r = await rec(w1);
  assert(r.wrongCount === 1 && r.consecutiveCorrect === 0 && r.correctCount === 0, `Chưa nhớ: ${JSON.stringify(r)}`);
  assert(r.status === 'learning' && r.box === 1 && r.lastWrongAt, `Chưa nhớ should reset to learning/box 1 with lastWrongAt: ${JSON.stringify(r)}`);
  assert((await rec(w2)) === undefined, 'the card shown next is not flipped yet: nothing recorded');
  const saved = (await b.storage('myenglishlib_flashcard_state'))?.stages?.['1'];
  assert(saved?.currentIndex === 2, `flashcard state should resume at card 3, got ${JSON.stringify(saved)}`);
  // Rating needs no flip: both buttons are enabled on the front face and work straight away.
  assert(await b.ev("return !document.querySelector('.card-flipper.flipped') && !document.querySelector('#btnSrsForgot').disabled && !document.querySelector('#btnSrsRemembered').disabled"), 'rating buttons should be enabled before flipping');
  await b.click('#btnSrsRemembered');
  await b.waitUntil(`document.querySelector('.flashcard-big-word')?.textContent.trim() !== ${JSON.stringify(w2.word)}`, 'card after rating without flip');
  assert((await rec(w2))?.correctCount === 1, `rating without flipping should record correct, got ${JSON.stringify(await rec(w2))}`);
  await b.sleep(350);
  await b.click('#btnNextCard'); // Tiếp Theo past an unflipped card records nothing
  await b.waitUntil(`document.querySelector('.flashcard-big-word')?.textContent.trim() === ${JSON.stringify(w4.word)}`, `card "${w4.word}"`);
  assert((await rec(w3)) === undefined, `skipping an unflipped card must record nothing, got ${JSON.stringify(await rec(w3))}`);
  assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);

  await b.open('mistakes.html'); // only the "Chưa nhớ" word is a mistake
  await b.waitUntil(`document.querySelector('#mistakeCountText')?.textContent.trim() === '1'`, 'mistake count 1');
  assert(await b.count('#mistakesGrid .vocab-card') === 1, 'Sổ từ sai should list exactly 1 word');
  assert(await b.count(`#mistakesGrid .vocab-card[data-id="${w1.id}"]`) === 1, `mistake list is missing "${w1.word}"`);
  assert(await b.count(`#mistakesGrid .vocab-card[data-id="${w0.id}"]`) === 0, `"${w0.word}" (Đã nhớ) must not be a mistake`);
  return `unflipped -> nothing; flip -> learning/box 1; Đã nhớ keeps box 1 (correct 1, streak 1); Chưa nhớ -> wrong 1 and listed in Sổ từ sai`;
}

async function dictionaryFilters(b) {
  const learned = [3, 450];
  await b.resetStorage({ [WP]: Object.fromEntries(learned.map((id) => [id, wpRecord({ correctCount: 1, consecutiveCorrect: 1 })])) });
  await b.open('dictionary.html');
  const badge = () => b.text('#resultCountBadge');
  const cards = () => b.count('#vocabGrid .vocab-card');
  const ids = () => b.ev(`return [...document.querySelectorAll('#vocabGrid .vocab-card')].map(c => Number(c.dataset.id)).sort((a, b) => a - b)`);
  await b.waitUntil(`document.querySelectorAll('#vocabGrid .vocab-card').length === 24`, '24 cards rendered');
  const all = await badge();
  assert(/^880\b/.test(all), `unfiltered badge is "${all}", expected 880`);

  // search narrows, clearing restores
  await b.ev(`const i = document.querySelector('#searchInput'); i.value = 'cat'; i.dispatchEvent(new Event('input', { bubbles: true }))`);
  await b.waitUntil(`document.querySelector('#resultCountBadge').textContent.trim() !== ${JSON.stringify(all)}`, 'search to narrow results');
  const n = Number((await badge()).match(/\d+/)[0]);
  assert(n > 0 && n < 880, `"cat" matched ${n} words`);
  assert(await cards() === Math.min(n, 24), `${n} matches but ${await cards()} cards rendered`);
  // tìm không phân biệt dấu: "cat" khớp cả "cắt"
  const miss = await b.ev(`return [...document.querySelectorAll('#vocabGrid .vocab-card')].filter(c => !c.textContent.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').includes('cat')).length`);
  assert(miss === 0, `${miss} rendered cards do not contain "cat"`);
  await b.click('#searchClearBtn');
  await b.waitUntil(`document.querySelector('#resultCountBadge').textContent.trim() === ${JSON.stringify(all)}`, 'clear to restore 880');
  assert(await cards() === 24, `after clearing: ${await cards()} cards, expected 24`);
  assert(await b.ev(`return document.querySelector('#searchInput').value === ''`), 'search input not emptied');

  // stage filter
  await b.ev(`const s = document.querySelector('#filterStage'); s.value = '2'; s.dispatchEvent(new Event('change', { bubbles: true }))`);
  await b.waitUntil(`/^80\\b/.test(document.querySelector('#resultCountBadge').textContent.trim())`, 'stage 2 -> 80 words');
  await b.ev(`const s = document.querySelector('#filterStage'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true }))`);
  await b.waitUntil(`/^880\\b/.test(document.querySelector('#resultCountBadge').textContent.trim())`, 'stage all -> 880 words');

  // status filter: only the two seeded learned words
  await b.click('.status-btn[data-status="learned"]');
  await b.waitUntil(`document.querySelector('#resultCountBadge').textContent.trim().startsWith('2 ')`, 'learned -> 2 words');
  const got = await ids();
  assert(JSON.stringify(got) === JSON.stringify(learned), `learned filter shows ${got}, expected ${learned}`);
  assert(await b.count('#vocabGrid .vocab-card.learned') === 2, 'learned cards should carry the .learned class');
  await b.click('.status-btn[data-status="unlearned"]');
  await b.waitUntil(`document.querySelector('#resultCountBadge').textContent.trim().startsWith('878 ')`, 'unlearned -> 878 words');
  assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);
  return `search "cat" -> ${n} words, cleared -> 880/24 cards; stage 2 -> 80; Đã học -> ${learned}; Chưa học -> 878`;
}

// seeded mistakes: id -> [wrongCount, consecutiveCorrect]
const MISTAKE_SEED = { 11: [1, 2], 12: [1, 2], 13: [3, 0], 14: [2, 0], 15: [1, 1], 16: [1, 0] };

/** Answer the current mistake question correctly; checks the progress dots move by one. Returns the word id. */
async function answerMistakeCorrect(b) {
  const { session } = await b.storage(MISTAKE_RUN);
  const q = session.questions[session.index];
  const before = MISTAKE_SEED[q.targetId][1];
  const dots = () => b.count('.practice-consecutive-dots .dot-active');
  assert(await dots() === before, `word ${q.targetId}: ${await dots()} dots before answering, expected ${before}`);
  await b.click(`.quiz-option-btn[data-id="${q.correctOptionId}"]`);
  await b.waitUntil(`document.querySelector('.quiz-option-btn.correct')`, 'answer marked');
  assert(await dots() === before + 1, `word ${q.targetId}: ${await dots()} dots after a correct answer, expected ${before + 1}`);
  const t = await b.text('#practiceConsecutiveText');
  assert(t === `${before + 1}/3 lần đúng`, `progress text "${t}"`);
  if (before + 1 >= 3) assert((await b.text('#practiceFeedbackBox')).includes('đã được khắc phục'), 'a word reaching 3/3 should say it is fixed');
  return q.targetId;
}

async function nextMistake(b) {
  const idx = (await b.storage(MISTAKE_RUN)).session.index;
  await b.click('#btnNextQuestion');
  await b.waitUntil(`document.querySelector('.rs-card') || JSON.parse(localStorage.getItem('${MISTAKE_RUN}'))?.session.index > ${idx}`, `question after ${idx}`);
}

async function mistakesPractice(b) {
  const seed = {};
  for (const [id, [wrong, streak]] of Object.entries(MISTAKE_SEED)) seed[id] = wpRecord({ wrongCount: wrong, consecutiveCorrect: streak, lastWrongAt: Date.now() });
  await b.resetStorage({ [WP]: seed });
  await b.open('mistakes.html');
  await b.waitUntil(`document.querySelector('#mistakeCountText')?.textContent.trim() === '6'`, 'mistake count 6');
  assert(await b.count('#mistakesGrid .vocab-card') === 6, 'list should show 6 mistake cards');
  const first = await b.ev(`return Number(document.querySelector('#mistakesGrid .vocab-card').dataset.id)`);
  assert(first === 13, `most-wrong word (13) should be listed first, got ${first}`);

  await b.click('#btnPracticeMistakes');
  await b.waitFor('.quiz-option-btn');
  assert(/1\s*\/\s*6/.test(await b.text('.quiz-progress-text')), `progress "${await b.text('.quiz-progress-text')}", expected 6 questions`);

  const done = [];
  for (let i = 0; i < 3; i++) { done.push(await answerMistakeCorrect(b)); await nextMistake(b); }

  // reload mid-run: question 4 restored, then again after answering it but before Next
  const sig = () => b.ev(`return JSON.stringify({ p: document.querySelector('.quiz-progress-text')?.textContent.trim(),
    t: document.querySelector('.quiz-target-word')?.textContent.trim(), c: document.querySelector('#practiceConsecutiveText')?.textContent.trim(),
    dots: document.querySelectorAll('.practice-consecutive-dots .dot-active').length,
    opts: [...document.querySelectorAll('.quiz-option-btn')].map(o => o.textContent.trim()).join('|'),
    answered: !!document.querySelector('.quiz-option-btn.correct'), next: getComputedStyle(document.querySelector('#btnNextQuestion')).display })`);
  let before = await sig();
  assert(before.includes('4 / 6') || before.includes('4/6'), `expected to be on question 4, got ${before}`);
  await b.reload(); await b.waitFor('.quiz-option-btn');
  let after = await sig();
  assert(after === before, `restore differs\n  before ${before}\n  after  ${after}`);
  done.push(await answerMistakeCorrect(b));
  before = await sig();
  assert(JSON.parse(before).answered && JSON.parse(before).next !== 'none', 'answered state should show the Next button');
  await b.reload(); await b.waitFor('.quiz-option-btn.correct');
  after = await sig();
  assert(after === before, `answered-state restore differs\n  before ${before}\n  after  ${after}`);
  await nextMistake(b);
  for (let i = 4; i < 6; i++) { done.push(await answerMistakeCorrect(b)); await nextMistake(b); }

  await b.waitFor('.rs-card[data-rs-kind="mistakes"]');
  await b.shot('i-mistakes-result');
  assert(new Set(done).size === 6, `each of the 6 words should be asked once, got ${done}`);
  // điểm đếm lên (hoạt ảnh) rồi mới dừng ở số cuối
  await b.waitUntil(`document.querySelector('.rs-score-num.is-landed')`, 'score count-up finished', 4000).catch(() => {});
  const score = await b.text('.rs-score');
  assert(score === '6 / 6 đúng', `score "${score}"`);
  assert((await b.text('.rs-sub, .rs-perfect')) === 'Đã khắc phục 2 từ', `subtitle "${await b.text('.rs-sub, .rs-perfect')}" (words 11 and 12 reached 3/3)`);
  assert((await b.storage(MISTAKE_RUN))?.session?.result, 'a finished run keeps its result until the learner leaves it');
  const wp = await b.storage(WP);
  assert(wp[11].consecutiveCorrect === 3 && wp[13].consecutiveCorrect === 1 && wp[13].wrongCount === 3, `progress after run: 11=${JSON.stringify(wp[11])}`);
  assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);

  // F5 on the result screen shows the same result again (not recorded twice)
  await b.reload(); await b.waitFor('.rs-card[data-rs-kind="mistakes"]');
  assert((await b.text('.rs-score')) === '6 / 6 đúng', `result after F5: "${await b.text('.rs-score')}"`);
  assert(JSON.stringify((await b.storage(WP))[11]) === JSON.stringify(wp[11]), 'reloading the result must not record answers again');

  await b.click('[data-rs-id="back-to-list"]'); // 2 words resolved -> 4 left
  await b.waitUntil(`document.querySelector('#mistakeCountText').textContent.trim() === '4' && document.querySelector('#mistakesListView').style.display !== 'none'`, 'list with 4 mistakes');
  assert(await b.count('#mistakesGrid .vocab-card') === 4, 'resolved words should leave the list');
  assert(await b.storage(MISTAKE_RUN) === null, 'leaving the result clears the saved run');
  return '6 listed (worst first); one run all correct -> 6 / 6, 2 fixed; dots +1 per answer; reload restores Q4 before and after answering; F5 keeps the result';
}

async function logoutCleanup(b) {
  await b.resetStorage();
  await b.open('index.html');
  await b.waitFor('.roadmap-stage-card');
  const wiped = ['myenglishlib_active_test', 'myenglishlib_flashcard_state', MISTAKE_RUN, 'myenglishlib_unlock_all_stages'];
  const kept = { myenglishlib_theme: 'ocean', myenglishlib_game_best_x: '42' };
  const res = await b.ev(`
    const wiped = ${JSON.stringify(wiped)}, kept = ${JSON.stringify(kept)};
    for (const k of wiped) localStorage.setItem(k, '{"x":1}');
    for (const k in kept) localStorage.setItem(k, kept[k]);
    document.documentElement.classList.add('has-active-test');
    const { storage } = await import('./js/core/storage.js');
    storage.resetToDefault();
    return { left: wiped.filter(k => localStorage.getItem(k) !== null),
      kept: Object.fromEntries(Object.keys(kept).map(k => [k, localStorage.getItem(k)])),
      cls: document.documentElement.classList.contains('has-active-test') };`);
  assert(!res.left.length, `still present after resetToDefault: ${res.left}`);
  assert(JSON.stringify(res.kept) === JSON.stringify(kept), `device settings changed: ${JSON.stringify(res.kept)}`);
  assert(!res.cls, 'html.has-active-test should be removed');
  assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);
  return 'resetToDefault removed 4 session keys + has-active-test; theme and game-best kept';
}

async function checkpointPassResult(b) {
  await playStage3Checkpoint(b, () => true);
  await b.shot('k-checkpoint-pass');
  const title = await b.text('.rs-title');
  assert(title === 'Vượt qua Checkpoint Chặng 3', `title "${title}"`);
  const primary = await b.ev(`const a = document.querySelector('.rs-actions .btn-3d-primary'); return a && { label: a.textContent.trim(), href: a.getAttribute('href'), id: a.dataset.rsId }`);
  assert(primary?.label === 'Sang Chặng 4' && primary.id === 'next-stage' && primary.href === 'flashcard.html?stage=4', `primary action ${JSON.stringify(primary)}`);
  assert(await b.count('.rs-status.pass') === 1, 'pass status chip missing');
  assert(await b.count('[data-rs-id="retry-wrong"]') === 0, 'no wrong answers -> no retry button');
  const st = await b.storage(STAGES);
  assert(st?.['3']?.completed && !st['4'], `stage 3 completed and no stage 4 entry expected, got ${JSON.stringify(st)}`);

  // F5 on the result screen shows the same result again, without recording the attempt twice
  assert((await b.storage(ACTIVE))?.engineState?.session?.result, 'a finished test keeps its result until the learner leaves it');
  await b.reload(); await b.waitFor('.rs-card');
  assert((await b.text('.rs-title')) === title, `title after F5: "${await b.text('.rs-title')}"`);
  assert(JSON.stringify(await b.storage(STAGES)) === JSON.stringify(st), 'reloading the result must not record the checkpoint again');
  assert(await b.ev(`return getComputedStyle(document.querySelector('#testSetupView')).display === 'none'`), 'setup hidden behind the restored result');
  // Leaving the result (Đổi Thiết Lập) clears it; opening test.html again (not F5) shows setup, not the old result
  await b.click('[data-rs-id="reconfigure"]');
  await b.waitUntil(`document.querySelector('#testSetupView').style.display === 'block'`, 'setup after Đổi Thiết Lập');
  assert(await b.storage(ACTIVE) === null, 'leaving the result clears the saved test');
  await b.resetStorage(stage3Seed());
  await startTest(b, 'type=quiz&mode=checkpoint&stage=3');
  await playAll(b, 'quiz', () => true);
  await b.open('test.html');
  await b.waitUntil(`document.querySelector('#setupTestStage option')?.textContent.includes('(')`, 'test page ready');
  assert(await b.count('.rs-card') === 0 && await b.storage(ACTIVE) === null, 'a finished result only comes back on F5, not on a new visit');
  assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);
  return 'title, "Sang Chặng 4" -> flashcard.html?stage=4, stage 3 completed once; F5 keeps the result; leaving clears it';
}

async function scrambleResultMobile(b) {
  await b.resetStorage();
  const type = await startTest(b, 'type=scramble', { count: 10 });
  await playAll(b, type, (i) => i % 2 === 0); // half wrong
  try {
    await b.mobile(true);
    await b.ev(`document.querySelectorAll('.rs-more').forEach(m => m.click())`); // reveal hidden rows
    await b.shot('l-scramble-result-390');
    // The squeezed-row bug put the answer in a narrow side column. Scramble rows must stack: every part spans the row.
    // Height depends on the random sentences (long ones wrap to 4-5 lines), so it is only a sanity cap.
    const rows = await b.ev(`return [...document.querySelectorAll('.rs-row')].map(r => {
      const w = r.clientWidth - 28, bw = (sel) => r.querySelector(sel)?.getBoundingClientRect().width ?? 0;
      return { h: Math.round(r.getBoundingClientRect().height), word: Math.round(bw('.rs-word') / w * 100), picked: Math.round(bw('.rs-picked') / w * 100), meaning: Math.round(bw('.rs-meaning') / w * 100) };
    })`);
    assert(rows.length > 0, 'scramble result shows no wrong rows');
    const bad = rows.filter((r) => r.word < 90 || r.picked < 90 || r.meaning < 90 || r.h >= 320 || r.h < 20);
    assert(!bad.length, `${bad.length}/${rows.length} rows squeezed or odd: ${JSON.stringify(bad)}`);
    const [sw, iw] = await b.hscroll();
    assert(sw <= iw, `horizontal scroll at 390px (${sw} > ${iw})`);
    assert(!b.errors().length, `console errors ${b.errors().join(' / ')}`);
    const hs = rows.map((r) => r.h);
    return `${rows.length} wrong rows span the full width, heights ${Math.min(...hs)}-${Math.max(...hs)}px, no hscroll at 390px`;
  } finally { await b.mobile(false); }
}

const SCENARIOS = [
  ['a quiz result + "Ôn lại" N', quizResultRetry],
  ['b checkpoint bypass', checkpointBypass],
  ['c F5 restore mid-quiz', restoreMidQuiz],
  ['d scramble check disabled', scrambleCheckDisabled],
  ['e pages load, no hscroll', pagesLoad],
  ['f ?stage=3 select', stageQueryParam],
  ['g flashcard rate + Sổ từ sai', flashcardRating],
  ['h dictionary search/stage/status', dictionaryFilters],
  ['i mistakes run + restore', mistakesPractice],
  ['j logout cleanup (no login)', logoutCleanup],
  ['k checkpoint pass result', checkpointPassResult],
  ['l scramble result at 390px', scrambleResultMobile],
  ['m roadmap: all stages open', roadmapAllOpen],
  ['n header stays on scroll', stickyHeader],
  ['o flashcard fits one screen', fitsWithoutScrolling],
  ['p bottom nav ships in HTML', bottomNavInHtml],
  ['q game reconfigure mid-round', gameReconfigure],
];

const only = process.argv[2]; // optional: letter, e.g. `node scripts/e2e/smoke.mjs c`
const b = await launch();
const rows = [];
try {
  for (const [name, fn] of SCENARIOS) {
    if (only && !name.startsWith(only)) continue;
    const t = Date.now();
    let status = 'PASS', note;
    try { note = await fn(b); } catch (e) { status = 'FAIL'; note = String(e.message).split('\n')[0]; console.error(`\n[${name}] ${e.message}\n`); }
    rows.push({ status, scenario: name, secs: ((Date.now() - t) / 1000).toFixed(1), note });
    console.log(`${status}  ${name}  (${rows.at(-1).secs}s)  ${note}`);
  }
} finally {
  await b.close();
}
const failed = rows.filter((r) => r.status === 'FAIL').length;
console.log(`\n${rows.length - failed}/${rows.length} passed. Screenshots: scripts/e2e/out/`);
process.exit(failed ? 1 : 0);
