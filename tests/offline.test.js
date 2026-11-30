import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

import { buildOfflineManifest, ROOT } from '../scripts/offline-manifest.mjs';

// sw.js là classic script: chạy trong vm với `self` giả để lấy luật thuần ra test
function loadSwRules() {
  const self = { addEventListener() {}, registration: { scope: 'https://app.test/' } };
  vm.runInNewContext(readFileSync(join(ROOT, 'sw.js'), 'utf8'), { self, URL, Response: class {}, Request: class {} });
  return self.offlineRules;
}
const { offlineRoute, siteKey, fontFileUrls, filesToFetch } = loadSwRules();
const SCOPE = 'https://app.test/';

describe('offline manifest', () => {
  const manifest = buildOfflineManifest();
  const files = Object.keys(manifest.files);

  test('has every page, its scripts and stylesheets', () => {
    const pages = readdirSync(ROOT).filter((n) => n.endsWith('.html'));
    assert.ok(pages.length >= 6);
    for (const page of pages) {
      assert.ok(files.includes(page), page);
      const html = readFileSync(join(ROOT, page), 'utf8');
      for (const [, ref] of html.matchAll(/(?:src|href)="((?:js|css|icons|images)\/[^"]+)"/g)) {
        assert.ok(files.includes(ref), `${page} -> ${ref}`);
      }
    }
  });

  test('has both vocabulary files and the web manifest', () => {
    for (const f of ['vocabulary_cambridge_a1_a2.json', 'vocabulary_a2_advance.json', 'manifest.webmanifest']) {
      assert.ok(files.includes(f), f);
    }
  });

  test('leaves out tooling, docs, tests and the service worker itself', () => {
    for (const f of files) {
      assert.doesNotMatch(f, /^(?:tests|scripts|docs|partials|node_modules)\/|\.md$|^sw\.js$|^package|^firebase|^firestore/, f);
    }
  });

  test('lists the Firebase SDK the app imports and the font stylesheet', () => {
    const firebase = readFileSync(join(ROOT, 'js/core/firebase.js'), 'utf8');
    for (const [url] of firebase.matchAll(/https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+\.js/g)) {
      assert.ok(manifest.external.includes(url), url);
    }
    assert.ok(manifest.external.some((u) => u.startsWith('https://fonts.googleapis.com/css2?family=Quicksand')));
    assert.ok(manifest.external.every((u) => !u.includes('&amp;')));
  });

  test('hash changes with content only', () => {
    assert.deepEqual(buildOfflineManifest().files, manifest.files);
    assert.match(manifest.files['index.html'], /^[0-9a-f]{12}$/);
  });
});

describe('sw offlineRoute', () => {
  test('site files go network-first, except the worker and its manifest', () => {
    assert.equal(offlineRoute('https://app.test/test.html?type=quiz', SCOPE), 'site');
    assert.equal(offlineRoute('https://app.test/js/core/storage.js', SCOPE), 'site');
    assert.equal(offlineRoute('https://app.test/sw.js', SCOPE), null);
    assert.equal(offlineRoute('https://app.test/offline-files.json', SCOPE), null);
  });

  test('versioned SDK and font files are cache-first, font CSS revalidates', () => {
    assert.equal(offlineRoute('https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js', SCOPE), 'immutable');
    assert.equal(offlineRoute('https://fonts.gstatic.com/s/quicksand/v31/x.woff2', SCOPE), 'immutable');
    assert.equal(offlineRoute('https://fonts.googleapis.com/css2?family=Quicksand', SCOPE), 'font-css');
  });

  test('Firestore, auth and avatars are never touched', () => {
    for (const url of [
      'https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel',
      'https://identitytoolkit.googleapis.com/v1/accounts:lookup',
      'https://myuyen-344fb.firebaseapp.com/__/auth/iframe',
      'https://lh3.googleusercontent.com/a/photo'
    ]) assert.equal(offlineRoute(url, SCOPE), null, url);
  });
});

describe('sw siteKey', () => {
  test('drops the query so one cached page serves every ?type=', () => {
    assert.equal(siteKey('https://app.test/test.html?type=quiz&autostart=1'), 'https://app.test/test.html');
  });
  test('maps the root to index.html', () => {
    assert.equal(siteKey('https://app.test/'), 'https://app.test/index.html');
  });
});

describe('sw filesToFetch', () => {
  test('fetches new, changed and missing-from-cache files only', () => {
    const next = { 'a.js': '1', 'b.js': '2', 'c.js': '3', 'd.js': '4' };
    const old = { 'a.js': '1', 'b.js': 'x', 'd.js': '4' };
    const cached = new Set(['a.js', 'b.js']);
    assert.deepEqual([...filesToFetch(next, old, cached)].sort(), ['b.js', 'c.js', 'd.js']);
  });
});

describe('sw fontFileUrls', () => {
  test('pulls the woff2 links out of a Google Fonts stylesheet', () => {
    const css = '@font-face { src: url(https://fonts.gstatic.com/s/quicksand/v31/a.woff2) format("woff2"); }\n'
      + '@font-face { src: url(https://fonts.gstatic.com/s/quicksand/v31/b.woff2) format("woff2"); }';
    assert.deepEqual([...fontFileUrls(css)], [
      'https://fonts.gstatic.com/s/quicksand/v31/a.woff2',
      'https://fonts.gstatic.com/s/quicksand/v31/b.woff2'
    ]);
  });
});
