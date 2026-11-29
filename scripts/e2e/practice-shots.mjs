// Chụp lại 4 ảnh màn chơi dùng ở màn thiết lập test.html (images/practice/*.png).
// Chạy lại khi giao diện màn chơi đổi:  node scripts/e2e/practice-shots.mjs [dạng...]
// (không truyền dạng nào = chụp lại tất cả; ví dụ: node scripts/e2e/practice-shots.mjs match)
// Ảnh 390×844 (khung điện thoại), theme Rose Đỏ; màn thiết lập chỉ hiện phần trên (tỉ lệ 5:4).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'images/practice');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Ẩn header, bottom nav; khung Mưa Từ thấp lại để ô gõ lọt vào ảnh
const CLEAN = `
  const st = document.createElement('style');
  st.textContent = '.mochi-header,.header-nav-mobile-bottom{display:none!important}'
    + '.app-shell{padding-bottom:0!important}.main-container{padding-top:12px!important}'
    + '.wr-area{height:360px!important}';
  document.head.appendChild(st); window.scrollTo(0, 0); return 1;`;

const SHOTS = [
  { type: 'quiz', mode: 'en_to_vi' },
  { type: 'scramble', mode: 'vi_to_en', setup: `[...document.querySelectorAll('[data-uid]')].slice(0, 2).forEach(x => x.click()); return 1;` },
  { type: 'fill-blank' },
  // Ghép Cặp: bỏ dải "Đổi Thiết Lập", thẻ thấp lại để cả bàn 4×4 lọt vào ảnh (không còn ô trống), một thẻ đang chọn
  { type: 'match', wait: 1400, setup: `const st = document.createElement('style'); st.textContent = '#autoAdvanceSlot{display:none!important}.mg-tile{min-height:46px!important;padding:3px!important;border-radius:12px!important}.mg-board{gap:6px!important}.mg-level{display:none!important}'; document.head.appendChild(st); const s = document.querySelector('#autoAdvanceSlot')?.parentElement; if (s) s.style.display = 'none'; document.querySelector('.mg-tile.is-en')?.click(); return 1;` },
  { type: 'word-rain', wait: 6500, setup: `const i = document.querySelector('#wrInput'); i.value = document.querySelector('.wr-tile .wr-tile-hint').textContent.trim()[0]; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;` },
];

const b = await launch();
try {
  await b.mobile(true);
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  for (const s of SHOTS.filter(x => !only.length || only.includes(x.type))) {
    await b.resetStorage({ myenglishlib_theme: 'dusty-rose' });
    await b.open('test.html?type=' + s.type);
    await b.waitUntil(`document.querySelector('#setupTestStage option')?.textContent.includes('(')`);
    if (s.mode) await b.ev(`document.querySelector('#setupTestSubmodeGroup [data-mode="${s.mode}"]')?.click(); return 1;`);
    await b.click('#btnStartTest');
    await sleep(s.wait || 1200);
    if (s.setup) await b.ev(s.setup);
    await b.ev(CLEAN);
    await sleep(300);
    const tmp = await b.shot('practice-' + s.type);
    fs.copyFileSync(tmp, path.join(OUT, s.type + '.png'));
    console.log(s.type, b.errors().length ? b.errors() : 'ok');
  }
} finally {
  await b.close();
}
