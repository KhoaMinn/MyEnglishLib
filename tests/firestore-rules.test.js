// Không chạy được emulator Firestore trên máy này (cần JDK mới), nên file này là lớp bảo vệ
// thay thế: đọc firestore.rules dạng văn bản (không phụ thuộc gì) rồi
//   1) kiểm tra cấu trúc hợp lý,
//   2) đối chiếu với code client (key allowlist, giới hạn số, số từ vựng),
//   3) chấm điểm payload thật của client với các mệnh đề `allow write` của luật.
// Đây KHÔNG thay thế việc thử trên Rules Playground — xem docs/firestore-rules-testing.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SNAPSHOT_KEYS, PROGRESS_DOC_KEYS, buildProgressDoc, normalizeSnapshot } from '../js/core/sync/merge.js';
import { LEADERBOARD_LIMITS, buildLeaderboardPayload } from '../js/core/leaderboard-rank.js';

import {
  CODE, MASKED, UNCLOSED, TREE, DOCS,
  allNodes, findMatch, writeCondition, splitAnd, hasOnlyKeys, violatedClauses
} from './helpers/rules-eval.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const NOW = 1_800_000_000_000;
const USER = { uid: 'u1', displayName: 'An', photoURL: 'https://example.com/a.png' };
const STATS = { learnedCount: 10, studyTimeSeconds: 600, completedTests: 2, streak: 3, badge: 'Tân Binh Khởi Động' };
const AUTH = { uid: 'u1' };

// ---------------------------------------------------------------------------
// 1. Cấu trúc
// ---------------------------------------------------------------------------

test('rules: khai báo rules_version và service cloud.firestore', () => {
  assert.match(CODE, /^\s*rules_version\s*=\s*'2'\s*;/, "dòng đầu phải là rules_version = '2';");
  assert.match(CODE, /service\s+cloud\.firestore\s*\{/, 'thiếu service cloud.firestore { ... }');
  assert.equal(TREE.length, 1, 'phải có đúng một khối match /databases/{database}/documents ở cấp ngoài');
  assert.equal(TREE[0].path, '/databases/{database}/documents');
});

test('rules: ngoặc {} () [] cân bằng và chuỗi đóng đủ', () => {
  const pairs = { '}': '{', ')': '(', ']': '[' };
  const stack = [];
  let line = 1;
  for (const c of MASKED) {
    if (c === '\n') line++;
    else if ('{(['.includes(c)) stack.push({ c, line });
    else if (pairs[c]) {
      const top = stack.pop();
      assert.ok(top && top.c === pairs[c], `firestore.rules dòng ${line}: "${c}" không có ngoặc mở tương ứng`);
    }
  }
  assert.equal(stack.length, 0, `firestore.rules: ngoặc "${stack.at(-1)?.c}" mở ở dòng ${stack.at(-1)?.line} chưa đóng`);
  assert.equal(UNCLOSED, null, `firestore.rules dòng ${UNCLOSED}: chuỗi chưa đóng dấu nháy`);
});

test('rules: mỗi match lá đều có allow, mỗi allow có điều kiện', () => {
  for (const n of allNodes(TREE)) {
    if (n.children.length === 0) {
      assert.ok(n.allows.length > 0, `match ${n.path} không có câu lệnh allow nào (mặc định từ chối mọi thứ)`);
    } else {
      assert.ok(allNodes(n.children).some(c => c.allows.length > 0), `match ${n.path} chỉ chứa khối con không có allow`);
    }
    for (const a of n.allows) {
      assert.ok(a.condition, `match ${n.path}: "allow ${a.methods}" thiếu "if <điều kiện>"`);
    }
  }
});

test('rules: khối cuối cùng là catch-all từ chối match /{document=**}', () => {
  const last = DOCS.at(-1);
  assert.ok(last, 'không có khối match nào trong documents');
  assert.equal(last.path, '/{document=**}', `khối cuối phải là /{document=**}, hiện là ${last.path}`);
  assert.equal(last.allows.length, 1);
  assert.deepEqual([...last.allows[0].methods].sort(), ['read', 'write']);
  assert.equal(last.allows[0].condition, 'false', 'catch-all phải là "allow read, write: if false"');
});

test('rules: không có allow ghi nào là "if true"', () => {
  for (const n of allNodes(TREE)) {
    for (const a of n.allows) {
      const writes = a.methods.some(m => ['write', 'create', 'update', 'delete'].includes(m));
      if (writes) assert.notEqual(a.condition, 'true', `match ${n.path}: "allow ${a.methods}: if true" cho ai cũng ghi`);
    }
  }
});

test('rules: mọi collection gốc mà code client truy cập đều có match tương ứng', () => {
  const roots = new Set(DOCS.map(n => n.path.split('/')[1]).filter(s => !s.startsWith('{')));
  const files = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.js')) files.push(p);
    }
  })(join(ROOT, 'js'));
  const used = new Map();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\b(?:doc|collection|collectionGroup)\(\s*db\s*,\s*'([^']+)'/g)) {
      if (!used.has(m[1])) used.set(m[1], f.slice(ROOT.length + 1));
    }
    // duel.js đặt tên collection ở hằng `const ROOMS = 'duels'`
    for (const m of src.matchAll(/\bconst\s+ROOMS\s*=\s*'([^']+)'/g)) used.set(m[1], f.slice(ROOT.length + 1));
  }
  assert.ok(used.size >= 3, 'không tìm thấy truy cập Firestore nào trong js/ — regex quét có thể đã lỗi thời');
  for (const [root, file] of used) {
    assert.ok(roots.has(root), `${file} truy cập collection "${root}" nhưng firestore.rules không có match /${root}/... (sẽ bị catch-all chặn)`);
  }
});

// ---------------------------------------------------------------------------
// 2. users/{userId}/data/{document}
// ---------------------------------------------------------------------------

const PROGRESS_PATH = '/users/{userId}/data/{document}';

test('rules: allowlist tiến trình = SNAPSHOT_KEYS + updatedAt', () => {
  const ruleKeys = hasOnlyKeys(writeCondition(PROGRESS_PATH));
  const codeKeys = [...SNAPSHOT_KEYS, 'updatedAt'];
  const notAllowed = codeKeys.filter(k => !ruleKeys.includes(k));
  const unused = ruleKeys.filter(k => !codeKeys.includes(k));
  assert.deepEqual(notAllowed, [], `code ghi key [${notAllowed}] nhưng rules (users/.../data) KHÔNG cho phép -> người dùng không lưu được tiến trình`);
  assert.deepEqual(unused, [], `rules cho phép key [${unused}] mà code không ghi (SNAPSHOT_KEYS lệch rules?)`);
  assert.deepEqual([...PROGRESS_DOC_KEYS], codeKeys);
});

test('code: buildProgressDoc ghi đúng bộ key và firestorePort.save dùng nó', () => {
  const ruleKeys = hasOnlyKeys(writeCondition(PROGRESS_PATH));
  const doc = buildProgressDoc(normalizeSnapshot({}), NOW);
  const extra = Object.keys(doc).filter(k => !ruleKeys.includes(k));
  const missing = ruleKeys.filter(k => !(k in doc));
  assert.deepEqual(extra, [], `code ghi key [${extra}] nhưng rules không cho phép`);
  assert.deepEqual(missing, [], `rules cho phép key [${missing}] nhưng code không ghi`);
  assert.equal(doc.updatedAt, NOW);

  // sync.js không import được trong Node (Firebase CDN) -> kiểm tra văn bản nguồn
  const sync = read('js/core/sync.js');
  const save = sync.match(/async save\([^)]*\)\s*\{[\s\S]*?\n {2}\},/);
  assert.ok(save, 'không tìm thấy firestorePort.save trong js/core/sync.js');
  assert.match(save[0], /setDoc\(doc\(db,\s*'users',\s*uid,\s*'data',\s*'progress'\),\s*buildProgressDoc\(/,
    'firestorePort.save phải ghi users/{uid}/data/progress bằng buildProgressDoc(...)');
});

test('rules: điều kiện ghi tiến trình (chủ ghi được; người khác, khách, key lạ bị chặn)', () => {
  const cond = writeCondition(PROGRESS_PATH);
  const data = buildProgressDoc(normalizeSnapshot({}), NOW);
  const ctx = { data, auth: AUTH, userId: 'u1', now: NOW };
  assert.deepEqual(violatedClauses(cond, ctx), [], 'chủ tài khoản ghi payload hợp lệ mà bị chặn');
  assert.notDeepEqual(violatedClauses(cond, { ...ctx, auth: { uid: 'u2' } }), [], 'user khác ghi được vào data của u1');
  assert.notDeepEqual(violatedClauses(cond, { ...ctx, auth: null }), [], 'chưa đăng nhập mà ghi được');
  assert.notDeepEqual(violatedClauses(cond, { ...ctx, data: { ...data, isAdmin: true } }), [], 'ghi được key lạ');
});

// ---------------------------------------------------------------------------
// 3. leaderboard/{userId}
// ---------------------------------------------------------------------------

const LB_PATH = '/leaderboard/{userId}';
const lbCtx = (over = {}) => ({
  data: buildLeaderboardPayload(USER, STATS, NOW), auth: AUTH, userId: 'u1', now: NOW, ...over
});

test('rules: allowlist leaderboard = key của buildLeaderboardPayload', () => {
  const ruleKeys = hasOnlyKeys(writeCondition(LB_PATH));
  const codeKeys = Object.keys(buildLeaderboardPayload(USER, STATS, NOW));
  const notAllowed = codeKeys.filter(k => !ruleKeys.includes(k));
  const unused = ruleKeys.filter(k => !codeKeys.includes(k));
  assert.deepEqual(notAllowed, [], `code ghi key [${notAllowed}] vào leaderboard nhưng rules KHÔNG cho phép -> bảng xếp hạng ngừng cập nhật`);
  assert.deepEqual(unused, [], `rules cho phép key [${unused}] mà buildLeaderboardPayload không ghi`);
});

/** Giới hạn trên của một field trong luật: `data.F <= N` hoặc `data.F.size() <= N`. */
function ruleCap(condition, field, { size = false } = {}) {
  const re = new RegExp(`^request\\.resource\\.data\\.${field}${size ? '\\.size\\(\\)' : ''}\\s*<=\\s*(\\d+)$`);
  const hit = splitAnd(condition).map(c => c.match(re)).find(Boolean);
  assert.ok(hit, `rules leaderboard thiếu giới hạn trên cho ${field}${size ? '.size()' : ''}`);
  return Number(hit[1]);
}

test('rules: giới hạn leaderboard >= LEADERBOARD_LIMITS và đúng giá trị đã thoả thuận', () => {
  const cond = writeCondition(LB_PATH);
  const L = LEADERBOARD_LIMITS;
  const caps = {
    learnedCount: [ruleCap(cond, 'learnedCount'), L.learnedCount, 1835],
    studyTimeSeconds: [ruleCap(cond, 'studyTimeSeconds'), L.studyTimeSeconds, 31536000],
    completedTests: [ruleCap(cond, 'completedTests'), L.completedTests, 100000],
    streak: [ruleCap(cond, 'streak'), L.streak, 3650],
    'displayName.size()': [ruleCap(cond, 'displayName', { size: true }), L.displayNameLength, 100],
    'photoURL.size()': [ruleCap(cond, 'photoURL', { size: true }), L.photoURLLength, 1000],
    'badge.size()': [ruleCap(cond, 'badge', { size: true }), L.badgeLength, 40]
  };
  for (const [name, [rule, client, expected]] of Object.entries(caps)) {
    assert.ok(rule >= client, `rules cho ${name} <= ${rule} nhưng code kẹp tới ${client}: giá trị hợp lệ của code sẽ bị rules từ chối`);
    assert.equal(rule, expected, `rules ${name} <= ${rule}, kỳ vọng ${expected} — nếu đổi cố ý thì sửa cả test và LEADERBOARD_LIMITS`);
  }
});

test('rules: trần learnedCount = số từ vựng thật (vocabulary_cambridge_a1_a2.json + vocabulary_a2_advance.json)', () => {
  const total = JSON.parse(read('vocabulary_cambridge_a1_a2.json')).words.length
    + JSON.parse(read('vocabulary_a2_advance.json')).words.length;
  const cap = ruleCap(writeCondition(LB_PATH), 'learnedCount');
  assert.equal(cap, total, `rules cho learnedCount <= ${cap} nhưng file từ vựng có ${total} từ — cập nhật firestore.rules (và LEADERBOARD_LIMITS.learnedCount) cùng dữ liệu`);
  assert.equal(LEADERBOARD_LIMITS.learnedCount, total, `LEADERBOARD_LIMITS.learnedCount=${LEADERBOARD_LIMITS.learnedCount} nhưng file từ vựng có ${total} từ`);
});

test('rules: payload leaderboard từ code thoả MỌI mệnh đề kể cả với đầu vào cực đoan', () => {
  const cond = writeCondition(LB_PATH);
  const cases = {
    'bình thường': [USER, STATS],
    'không tên, không ảnh': [{ uid: 'u1', displayName: null, photoURL: null }, {}],
    'số khổng lồ': [USER, { learnedCount: 1e9, studyTimeSeconds: 1e12, completedTests: 1e9, streak: 1e9, badge: 'b'.repeat(500) }],
    'số âm / NaN / Infinity': [USER, { learnedCount: -5, studyTimeSeconds: NaN, completedTests: Infinity, streak: 'abc', badge: undefined }],
    'số thập phân': [USER, { learnedCount: 12.9, studyTimeSeconds: 99.5, completedTests: 0.2, streak: 3.99 }],
    'tên và ảnh quá dài': [{ uid: 'u1', displayName: 'x'.repeat(5000), photoURL: 'https://e.com/' + 'a'.repeat(2000) }, STATS],
    'ảnh http (không https)': [{ ...USER, photoURL: 'http://example.com/a.png' }, STATS],
    'ảnh javascript:': [{ ...USER, photoURL: 'javascript:alert(1)' }, STATS]
  };
  for (const [label, [user, stats]] of Object.entries(cases)) {
    const data = buildLeaderboardPayload(user, stats, NOW);
    const bad = violatedClauses(cond, lbCtx({ data }));
    assert.deepEqual(bad, [], `[${label}] rules sẽ từ chối payload mà code ghi, vi phạm: ${bad.join(' | ')}`);
  }
});

test('rules: leaderboard từ chối đúng các ca xấu (kiểm tra bộ chấm không "xanh giả")', () => {
  const cond = writeCondition(LB_PATH);
  const good = buildLeaderboardPayload(USER, STATS, NOW);
  const { streak: _omit, ...withoutStreak } = good;
  const deny = {
    'learnedCount 1836': lbCtx({ data: { ...good, learnedCount: 1836 } }),
    'learnedCount thập phân': lbCtx({ data: { ...good, learnedCount: 1.5 } }),
    'learnedCount âm': lbCtx({ data: { ...good, learnedCount: -1 } }),
    'studyTimeSeconds vượt trần': lbCtx({ data: { ...good, studyTimeSeconds: 31536001 } }),
    'completedTests vượt trần': lbCtx({ data: { ...good, completedTests: 100001 } }),
    'streak vượt trần': lbCtx({ data: { ...good, streak: 3651 } }),
    'uid trong doc khác uid của path': lbCtx({ data: { ...good, uid: 'u2' } }),
    'người khác ghi': lbCtx({ auth: { uid: 'u2' } }),
    'chưa đăng nhập': lbCtx({ auth: null }),
    'field lạ': lbCtx({ data: { ...good, isAdmin: true } }),
    'photoURL http': lbCtx({ data: { ...good, photoURL: 'http://x.com/a.png' } }),
    'displayName 101 ký tự': lbCtx({ data: { ...good, displayName: 'x'.repeat(101) } }),
    'badge 41 ký tự': lbCtx({ data: { ...good, badge: 'x'.repeat(41) } }),
    'lastActive ở tương lai (> now + 5 phút)': lbCtx({ data: { ...good, lastActive: NOW + 300001 } }),
    'thiếu field streak': lbCtx({ data: withoutStreak })
  };
  for (const [label, ctx] of Object.entries(deny)) {
    assert.notDeepEqual(violatedClauses(cond, ctx), [], `rules cho phép ca xấu: ${label}`);
  }
  const edge = { ...good, learnedCount: 1835, streak: 3650, lastActive: NOW + 300000, photoURL: '' };
  assert.deepEqual(violatedClauses(cond, lbCtx({ data: edge })), [], 'giá trị sát trần phải được cho phép');
});

test('rules: leaderboard đọc công khai, tiến trình chỉ chủ đọc', () => {
  const lbRead = findMatch(LB_PATH).allows.find(a => a.methods.includes('read'));
  assert.equal(lbRead?.condition, 'true', 'leaderboard phải đọc được công khai (trang xếp hạng chưa đăng nhập vẫn xem)');
  const pr = findMatch(PROGRESS_PATH).allows.find(a => a.methods.includes('read'));
  assert.match(pr.condition, /request\.auth\.uid\s*==\s*userId/, 'đọc tiến trình phải yêu cầu request.auth.uid == userId');
});
