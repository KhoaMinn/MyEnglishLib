// Chạy trong tiến trình con (tests/legacy-compat.test.js): mô phỏng "mở app" với localStorage CŨ.
//   node legacy-open-app.mjs '<json localStorage ban đầu>'
// In ra một dòng JSON: { log, final, snapshot, reads } — log là mọi lần ghi/xoá localStorage
// xảy ra khi nạp js/core/storage.js + sync.js (constructor StorageManager chạy ở đây).
import { register } from 'node:module';
import { installBrowserStubs } from './browser-stubs.mjs';

register(new URL('./firebase-stub-loader.mjs', import.meta.url));

const initial = JSON.parse(process.argv[2] || '{}');
const { mem, log } = installBrowserStubs(initial);

const repo = new URL('../../', import.meta.url);
const { storage, STORAGE_KEYS } = await import(new URL('js/core/storage.js', repo));
const sync = await import(new URL('js/core/sync.js', repo));

const reads = {
  learned: storage.getLearnedWords(),
  learnedCount: storage.getLearnedWords().length,
  favorites: storage.getFavorites(),
  streak: storage.getStreak(),
  studyTime: storage.getStudyTime(),
  completedTests: storage.getCompletedTestsCount(),
  dueCount: storage.getDueReviewCount(),
  mistakeIds: storage.getMistakeWordIds(),
  stages: storage.getStagesData(),
  attempts: storage.getAttempts()
};

process.stdout.write(JSON.stringify({
  log,
  final: Object.fromEntries(mem),
  snapshot: sync.getLocalSnapshot(),
  reads,
  keys: STORAGE_KEYS
}));
process.exit(0);
