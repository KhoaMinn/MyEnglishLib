// Server tĩnh để chạy thử trên máy: npm start (mặc định http://127.0.0.1:5173).
// Cần vì trang dùng ES modules — mở file:// trực tiếp sẽ bị trình duyệt chặn (CORS).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { buildOfflineManifest, MANIFEST_FILE } from './offline-manifest.mjs';
const args = process.argv.slice(2);
const openBrowser = args.includes('--open');
const [rootArg, portArg] = args.filter((a) => !a.startsWith('--'));
const root = path.resolve(rootArg || '.');
const port = Number(portArg || 5173);
const localUrl = `http://localhost:${port}/`;

// Mở trình duyệt mặc định ở localhost (đăng nhập Google không chạy ở 127.0.0.1).
function open(url) {
  const [cmd, cmdArgs] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).unref();
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  // Danh sách tải sẵn cho offline (sw.js) dựng mới mỗi lần hỏi, khỏi phải chạy `npm run offline`
  if (url.pathname === '/' + MANIFEST_FILE) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(buildOfflineManifest(root)));
    return;
  }
  let file = path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); console.log('404', url.pathname); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && openBrowser) { console.log(`Server đã chạy sẵn ở ${localUrl}`); open(localUrl); return; }
  throw err;
});
server.listen(port, '127.0.0.1', () => {
  console.log(`serving ${root} on ${localUrl} (đăng nhập Google chỉ chạy ở localhost, không phải 127.0.0.1)`);
  if (openBrowser) open(localUrl);
});
