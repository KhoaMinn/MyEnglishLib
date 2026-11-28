import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

import { applyShell, loadPartials, syncPages, shellPages, ROOT } from '../scripts/sync-shell.mjs';

const partials = {
  head: '  <meta name="x">\n',
  nav: [
    '<nav>',
    '  <a href="index.html" class="brand header-brand">Logo</a>',
    '  <a href="index.html" class="tab">Home</a>',
    '  <a href="about.html" class="tab">About</a>',
    '  <a href="about.html" id="menuLink">About (menu)</a>',
    '</nav>'
  ].join('\n')
};

describe('applyShell', () => {
  test('replaces the region between markers with the partial', () => {
    const html = '<head>\n  <!-- shell:head -->\n  <old>\n  <!-- /shell:head -->\n</head>';
    assert.equal(applyShell(html, partials),
      '<head>\n  <!-- shell:head -->\n  <meta name="x">\n  <!-- /shell:head -->\n</head>');
  });

  test('fills an empty region and is idempotent', () => {
    const html = 'a\n<!-- shell:head --><!-- /shell:head -->\nb';
    const once = applyShell(html, partials);
    assert.ok(once.includes('<meta name="x">'));
    assert.equal(applyShell(once, partials), once);
  });

  test('active="x" marks matching links (not the brand logo) with active + aria-current', () => {
    const out = applyShell('<!-- shell:nav active="about" -->\n<!-- /shell:nav -->', partials);
    assert.ok(out.includes('<a href="about.html" class="tab active" aria-current="page">About</a>'));
    assert.ok(out.includes('<a href="about.html" id="menuLink" class="active" aria-current="page">'));
    assert.ok(out.includes('<a href="index.html" class="tab">Home</a>'));

    const home = applyShell('<!-- shell:nav active="index" -->\n<!-- /shell:nav -->', partials);
    assert.ok(home.includes('<a href="index.html" class="tab active" aria-current="page">Home</a>'));
    assert.ok(home.includes('<a href="index.html" class="brand header-brand">Logo</a>'));
  });

  test('an active value that matches no link, or an unknown attribute, throws', () => {
    assert.throws(() => applyShell('<!-- shell:nav active="nope" --><!-- /shell:nav -->', partials), /matches no link/);
    assert.throws(() => applyShell('<!-- shell:nav colour="red" --><!-- /shell:nav -->', partials), /unknown attribute/);
  });

  test('preserves CRLF line endings', () => {
    const html = '<head>\r\n  <!-- shell:nav active="index" -->\r\n  <!-- /shell:nav -->\r\n</head>\r\n';
    const out = applyShell(html, partials);
    assert.ok(!/[^\r]\n/.test(out), 'every LF is preceded by CR');
    assert.ok(out.includes('Home</a>\r\n'));
    assert.equal(applyShell(out, partials), out);
  });

  test('leaves markers for unknown partials untouched', () => {
    const html = '<!-- shell:footer -->\nkeep me\n<!-- /shell:footer -->';
    assert.equal(applyShell(html, partials), html);
  });
});

describe('site pages', () => {
  test('every root page with markers is in sync with partials/ (run `npm run shell`)', () => {
    assert.ok(shellPages().length >= 6);
    assert.deepEqual(syncPages({ write: false }), []);
  });

  test('every full page uses the head and header partials', () => {
    for (const file of shellPages()) {
      const html = readFileSync(join(ROOT, file), 'utf8');
      assert.ok(html.includes('<!-- shell:head -->'), `${file}: shell:head`);
      assert.ok(/<!-- shell:header active="[\w-]+" -->/.test(html), `${file}: shell:header`);
      assert.ok(!/\s(?:src|href)="[^"]*\?v=/.test(html), `${file}: no ?v= cache busters`);
    }
  });

  test('head theme bootstrap maps legacy theme ids like theme.js normalizeThemeId()', () => {
    const source = loadPartials().head.match(/<script>([\s\S]*?)<\/script>/)[1];
    const run = (stored) => {
      let theme;
      vm.runInNewContext(source, {
        localStorage: { getItem: () => stored },
        document: { documentElement: { setAttribute: (_k, v) => { theme = v; } } }
      });
      return theme;
    };
    const cases = { null: 'dusty-rose', '': 'dusty-rose', default: 'dusty-rose', yellowish: 'chamomile', apricot: 'chamomile', blue: 'ocean', ocean: 'ocean', mint: 'mint' };
    for (const [stored, expected] of Object.entries(cases)) {
      assert.equal(run(stored === 'null' ? null : stored), expected, `stored "${stored}"`);
    }
    // Guard against theme.js gaining a new legacy id the bootstrap doesn't know.
    const themeJs = readFileSync(join(ROOT, 'js/components/theme.js'), 'utf8');
    const normalize = themeJs.match(/function normalizeThemeId[\s\S]*?\n\}/)[0];
    const legacyIds = [...normalize.matchAll(/themeId === '([\w-]+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(legacyIds, ['apricot', 'blue', 'default', 'yellowish']);
  });
});
