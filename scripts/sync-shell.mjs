// Page shell sync: copies the shared partials (partials/NAME.html) into the
// marked regions of every root page, so the header / head boilerplate lives in
// one place while pages stay plain static HTML (no build step, no runtime
// rendering).
//
//   <!-- shell:NAME attr="value" -->
//   ...generated, do not edit by hand...
//   <!-- /shell:NAME -->
//
// Usage:
//   node scripts/sync-shell.mjs          rewrite every root *.html that has markers
//   node scripts/sync-shell.mjs --check  exit 1 and list pages that are out of date
//
// Marker attributes:
//   active="page"  adds class "active" + aria-current="page" to every link in the
//                  partial whose href is "page.html" (except the .header-brand logo).

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const MARKER_RE = /<!-- shell:([a-z][\w-]*)((?:\s+[\w-]+="[^"]*")*)\s*-->[\s\S]*?(\r?\n)?([ \t]*)<!-- \/shell:\1 -->/g;
const ATTR_RE = /([\w-]+)="([^"]*)"/g;
const KNOWN_ATTRS = new Set(['active']);

function parseAttrs(source) {
  const attrs = {};
  for (const [, key, value] of source.matchAll(ATTR_RE)) attrs[key] = value;
  return attrs;
}

function markActive(content, page, name) {
  let hits = 0;
  const out = content.replace(/<a\b[^>]*>/g, (tag) => {
    const href = tag.match(/\shref="([^"]*)"/)?.[1];
    if (href !== `${page}.html`) return tag;
    const classMatch = tag.match(/\sclass="([^"]*)"/);
    const classes = classMatch ? classMatch[1].split(/\s+/).filter(Boolean) : [];
    if (classes.includes('header-brand')) return tag;
    hits += 1;
    let next = tag;
    if (!classes.includes('active')) {
      next = classMatch
        ? next.replace(classMatch[0], ` class="${[...classes, 'active'].join(' ')}"`)
        : next.replace(/>$/, ' class="active">');
    }
    if (!/\saria-current=/.test(next)) next = next.replace(/>$/, ' aria-current="page">');
    return next;
  });
  if (hits === 0) throw new Error(`shell:${name} active="${page}" matches no link in the partial`);
  return out;
}

function renderPartial(name, content, attrs) {
  for (const key of Object.keys(attrs)) {
    if (!KNOWN_ATTRS.has(key)) throw new Error(`shell:${name}: unknown attribute "${key}"`);
  }
  let out = content.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (attrs.active) out = markActive(out, attrs.active, name);
  return out;
}

/**
 * Replace every `<!-- shell:NAME ... -->…<!-- /shell:NAME -->` region whose NAME
 * is a key of `partials` with that partial's content. Unknown names are left
 * untouched. The file's line endings (CRLF or LF) are preserved. Idempotent.
 * @param {string} html
 * @param {Record<string, string>} partials  name -> partial source
 * @returns {string}
 */
export function applyShell(html, partials) {
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  return html.replace(MARKER_RE, (match, name, attrSource, _nl, indent) => {
    if (!Object.hasOwn(partials, name)) return match;
    const open = match.slice(0, match.indexOf('-->') + 3);
    const body = renderPartial(name, partials[name], parseAttrs(attrSource)).split('\n').join(eol);
    return `${open}${eol}${body}${eol}${indent}<!-- /shell:${name} -->`;
  });
}

export function loadPartials(root = ROOT) {
  const dir = join(root, 'partials');
  const partials = {};
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.html')) partials[basename(file, '.html')] = readFileSync(join(dir, file), 'utf8');
  }
  return partials;
}

/** Root *.html files that contain at least one shell marker. */
export function shellPages(root = ROOT) {
  return readdirSync(root)
    .filter((file) => file.endsWith('.html'))
    .filter((file) => readFileSync(join(root, file), 'utf8').includes('<!-- shell:'))
    .sort();
}

/**
 * Sync every shell page. Returns the names of pages whose content differed
 * (rewritten when `write` is true, only reported otherwise).
 */
export function syncPages({ root = ROOT, write = true } = {}) {
  const partials = loadPartials(root);
  const changed = [];
  for (const file of shellPages(root)) {
    const path = join(root, file);
    const before = readFileSync(path, 'utf8');
    const after = applyShell(before, partials);
    if (after === before) continue;
    changed.push(file);
    if (write) writeFileSync(path, after, 'utf8');
  }
  return changed;
}

function main(argv) {
  const check = argv.includes('--check');
  let changed;
  try {
    changed = syncPages({ write: !check });
  } catch (err) {
    console.error(`sync-shell: ${err.message}`);
    return 1;
  }
  if (check) {
    if (changed.length === 0) {
      console.log('sync-shell: all pages are in sync with partials/.');
      return 0;
    }
    console.error('sync-shell: out of date (run `npm run shell`):');
    for (const file of changed) console.error(`  - ${file}`);
    return 1;
  }
  console.log(changed.length ? `sync-shell: updated ${changed.join(', ')}` : 'sync-shell: nothing to update.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
