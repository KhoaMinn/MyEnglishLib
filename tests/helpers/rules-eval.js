// Bộ chấm firestore.rules dùng chung cho các test (firestore-rules.test.js, legacy-compat.test.js).
// Đọc firestore.rules dạng văn bản, dựng cây match/allow và chấm điều kiện `allow write` với payload thật.
// Không phải file test (không khớp tests/*.test.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
export const RULES = read('firestore.rules');

// ---------------------------------------------------------------------------
// Phân tích văn bản luật
// ---------------------------------------------------------------------------

/**
 * Quét một lần, giữ nguyên độ dài và vị trí:
 *  - code:   bỏ comment `//` (thay bằng khoảng trắng), giữ nguyên chuỗi
 *  - masked: như code nhưng nội dung chuỗi cũng thành khoảng trắng (để đếm ngoặc an toàn)
 * Trả thêm unclosedString (số dòng, 1-based) nếu có chuỗi không đóng trên cùng dòng.
 */
function scan(src) {
  let code = '';
  let masked = '';
  let unclosedString = null;
  let line = 1;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      if (src[j] !== c) unclosedString ??= line;
      const end = Math.min(j + 1, src.length);
      code += src.slice(i, end);
      masked += c + ' '.repeat(Math.max(0, end - i - 2)) + (src[j] === c ? c : ' ');
      i = end;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') { code += ' '; masked += ' '; i++; }
    } else {
      if (c === '\n') line++;
      code += c;
      masked += c;
      i++;
    }
  }
  return { code, masked, unclosedString };
}

const { code: CODE, masked: MASKED, unclosedString: UNCLOSED } = scan(RULES);
export { CODE, MASKED, UNCLOSED };

function matchingBrace(open) {
  let depth = 0;
  for (let i = open; i < MASKED.length; i++) {
    if (MASKED[i] === '{') depth++;
    else if (MASKED[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/** Các câu lệnh `allow ...;` nằm trực tiếp trong khối [from, to), bỏ qua khối con. */
function parseAllows(from, to, children) {
  const out = [];
  const re = /\ballow\s+([a-z][a-z, \t]*?)\s*(?::\s*if\s+|;)/g;
  re.lastIndex = from;
  let m;
  while ((m = re.exec(MASKED)) && m.index < to) {
    if (children.some(c => m.index > c.start && m.index < c.end)) continue;
    const condStart = m.index + m[0].length;
    const semi = MASKED.indexOf(';', condStart);
    out.push({
      methods: m[1].split(',').map(s => s.trim()),
      condition: m[0].endsWith(';') ? null : CODE.slice(condStart, semi).replace(/\s+/g, ' ').trim()
    });
    re.lastIndex = semi + 1;
  }
  return out;
}

/** Cây các khối `match /path { ... }`: { path, start, end, allows[], children[] }. */
function parseMatches(from, to) {
  const found = [];
  const re = /\bmatch\s+(\/(?:[^\s{]|\{[^}]*\})*)\s*\{/g;
  re.lastIndex = from;
  let m;
  while ((m = re.exec(MASKED)) && m.index < to) {
    const open = m.index + m[0].length - 1;
    const end = matchingBrace(open);
    const node = { path: CODE.slice(m.index, open).replace(/^match\s+/, '').trim(), start: open, end };
    node.children = parseMatches(open + 1, end);
    node.allows = parseAllows(open + 1, end, node.children);
    found.push(node);
    re.lastIndex = end + 1;
  }
  return found;
}

export const TREE = parseMatches(0, MASKED.length);
export const DOCS = TREE[0]?.children ?? []; // match /databases/{database}/documents

export function allNodes(nodes, acc = []) {
  for (const n of nodes) { acc.push(n); allNodes(n.children, acc); }
  return acc;
}

export function findMatch(path) {
  const n = allNodes(TREE).find(x => x.path === path);
  assert.ok(n, `firestore.rules thiếu khối "match ${path}" (code client có thể đang ghi vào path này)`);
  return n;
}

export function writeCondition(path) {
  const w = findMatch(path).allows.find(a => a.methods.includes('write'));
  assert.ok(w && w.condition, `"match ${path}" không có "allow write: if ..."`);
  return w.condition;
}

/** Tách biểu thức theo `&&` ở cấp ngoài cùng (không cắt trong (), [], chuỗi). */
export function splitAnd(expr) {
  const masked = scan(expr).masked;
  const parts = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && c === '&' && masked[i + 1] === '&') {
      parts.push(expr.slice(last, i).trim());
      last = i + 2;
      i++;
    }
  }
  parts.push(expr.slice(last).trim());
  return parts;
}

export function hasOnlyKeys(condition) {
  const m = condition.match(/request\.resource\.data\.keys\(\)\.hasOnly\(\s*\[([^\]]*)\]\s*\)/);
  assert.ok(m, 'không thấy request.resource.data.keys().hasOnly([...]) trong điều kiện ghi');
  return [...m[1].matchAll(/'([^']*)'/g)].map(x => x[1]);
}

// ---------------------------------------------------------------------------
// Bộ chấm điều kiện luật (chỉ hỗ trợ tập con cú pháp mà firestore.rules đang dùng)
// ---------------------------------------------------------------------------

export const RULE_HELPERS = {
  hasOnly: (obj, allowed) => Object.keys(obj).every(k => allowed.includes(k)),
  isString: v => typeof v === 'string',
  isInt: v => typeof v === 'number' && Number.isInteger(v),
  isNumber: v => typeof v === 'number',
  matches: (v, re) => typeof v === 'string' && new RegExp(`^(?:${re})$`).test(v)
};

/** Dịch một mệnh đề luật sang JS. Ném lỗi nếu gặp cú pháp chưa hỗ trợ (để test không "xanh giả"). */
function compileClause(clause) {
  let js = clause;
  js = js.replace(/request\.resource\.data\.keys\(\)\.hasOnly\(/g, 'R.hasOnly(d, ');
  js = js.replace(/request\.resource\.data\.(\w+)\s+is\s+(string|int|number)\b/g,
    (_, f, t) => `R.is${t[0].toUpperCase()}${t.slice(1)}(d.${f})`);
  js = js.replace(/request\.resource\.data\.(\w+)\.matches\(\s*('(?:[^'\\]|\\.)*')\s*\)/g,
    (_, f, re) => `R.matches(d.${f}, ${re})`);
  js = js.replace(/\.size\(\)/g, '.length');
  js = js.replace(/request\.time\.toMillis\(\)/g, 'now');
  js = js.replace(/request\.resource\.data/g, 'd');
  js = js.replace(/request\.auth\.uid/g, 'auth.uid');
  js = js.replace(/request\.auth\b/g, 'auth');
  if (/\b(request|resource|get|exists|diff|affectedKeys)\b/.test(scan(js).masked)) {
    throw new Error(`bộ chấm trong test chưa hỗ trợ cú pháp của mệnh đề: ${clause}`);
  }
  return new Function('R', 'd', 'auth', 'userId', 'now', `return (${js});`);
}

/** Danh sách mệnh đề bị vi phạm (rỗng = luật cho phép). Lỗi khi chấm (vd. thiếu field) = vi phạm. */
export function violatedClauses(condition, { data, auth, userId, now }) {
  return splitAnd(condition).filter(clause => {
    const fn = compileClause(clause);
    try { return !fn(RULE_HELPERS, data, auth, userId, now); } catch { return true; }
  });
}
