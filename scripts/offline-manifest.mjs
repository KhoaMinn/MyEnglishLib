// Danh sách file để service worker tải sẵn cho dùng offline (ADR 0010).
// `npm run offline` ghi ra offline-files.json ở gốc (không commit: firebase.json chạy nó
// ở predeploy; server chạy thử `npm start` dựng nó mỗi lần được hỏi).
// Mỗi file kèm mã băm nội dung: sw.js so mã băm để chỉ tải lại file đã đổi.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MANIFEST_FILE = 'offline-files.json';

const ROOT_FILE = /^(?:[\w-]+\.html|manifest\.webmanifest|vocabulary_[\w-]+\.json)$/;
const DIRS = ['js', 'css', 'icons', 'images'];
const ASSET = /\.(?:js|mjs|css|png|svg|webp|jpg|json)$/;

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (ASSET.test(name)) out.push(full);
  }
  return out;
}

const hash = (buf) => createHash('sha1').update(buf).digest('hex').slice(0, 12);

/** URL ngoài trang cần có khi offline: Firebase SDK (theo import thật) và CSS font trong head. */
export function externalUrls(root = ROOT) {
  const urls = new Set();
  for (const file of walk(join(root, 'js'), [])) {
    for (const m of readFileSync(file, 'utf8').matchAll(/https:\/\/www\.gstatic\.com\/firebasejs\/[^"'`\s]+\.js/g)) urls.add(m[0]);
  }
  const head = readFileSync(join(root, 'partials', 'head.html'), 'utf8');
  for (const m of head.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/g)) urls.add(m[1].replace(/&amp;/g, '&'));
  return [...urls].sort();
}

/** { files: { 'js/x.js': 'mãbăm' }, external: [url] } — đường dẫn tương đối, dấu `/`. */
export function buildOfflineManifest(root = ROOT) {
  const paths = readdirSync(root).filter((n) => ROOT_FILE.test(n)).map((n) => join(root, n));
  for (const d of DIRS) paths.push(...walk(join(root, d), []));
  const files = {};
  for (const full of paths.sort()) files[relative(root, full).split(sep).join('/')] = hash(readFileSync(full));
  return { files, external: externalUrls(root) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const manifest = buildOfflineManifest();
  writeFileSync(join(ROOT, MANIFEST_FILE), JSON.stringify(manifest) + '\n');
  console.log(`offline: ${Object.keys(manifest.files).length} file + ${manifest.external.length} URL ngoài -> ${MANIFEST_FILE}`);
}
