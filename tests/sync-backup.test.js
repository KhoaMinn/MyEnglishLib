import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, readBackup, isBackupStale, BACKUP_TTL_MS } from '../js/core/sync/backup.js';
import { mergeSameUser } from '../js/core/sync/merge.js';

const NOW = 1_800_000_000_000;
const snap = { learned: [1, 2, 3], studyTime: 500, wordProgress: { 1: { status: 'learning', box: 1, lastReviewedAt: NOW } } };

test('makeBackup: only when the account is known and progress is unsynced', () => {
  assert.deepEqual(makeBackup({ uid: 'u1', dirty: true }, snap, NOW), { v: 1, uid: 'u1', at: NOW, snapshot: snap });
  assert.equal(makeBackup({ uid: 'u1', dirty: false }, snap, NOW), null);
  assert.equal(makeBackup({ uid: null, dirty: true }, snap, NOW), null);
  assert.equal(makeBackup(null, snap, NOW), null);
  assert.equal(makeBackup({ uid: 'u1', dirty: true }, null, NOW), null);
});

test('readBackup: returns the snapshot only for the same uid and while fresh', () => {
  const raw = JSON.stringify(makeBackup({ uid: 'u1', dirty: true }, snap, NOW));
  assert.deepEqual(readBackup(raw, 'u1', NOW + 1000), snap);
  assert.equal(readBackup(raw, 'u2', NOW + 1000), null, 'other account must not see it');
  assert.equal(readBackup(raw, 'u1', NOW + BACKUP_TTL_MS + 1), null, 'expired');
  assert.equal(readBackup(raw, 'u1', NOW - 10 * 60000), null, 'timestamp from the future');
});

test('readBackup / isBackupStale never throw on garbage', () => {
  for (const bad of ['', 'nope', '{', '[]', 'null', '{"v":2}', '{"v":1,"uid":"u1"}', '{"v":1,"uid":"u1","at":1,"snapshot":5}']) {
    assert.equal(readBackup(bad, 'u1', NOW), null);
  }
  assert.equal(isBackupStale('{'), true);
  assert.equal(isBackupStale(''), false);
  assert.equal(isBackupStale(JSON.stringify({ v: 1, uid: 'u1', at: NOW }), NOW + 1000), false);
  assert.equal(isBackupStale(JSON.stringify({ v: 1, uid: 'u1', at: NOW }), NOW + BACKUP_TTL_MS + 1), true);
});

test('restoring a backup into an emptied device then merging with cloud loses nothing', () => {
  const backup = { learned: [1, 2, 3], favorites: [9], studyTime: 500, completedTests: 4,
    wordProgress: { 1: { status: 'review', box: 2, correctCount: 2, wrongCount: 0, consecutiveCorrect: 2, lastReviewedAt: NOW + 5 } } };
  const emptyDevice = { learned: [], favorites: [], studyTime: 0, completedTests: 0, wordProgress: {} };
  const restored = mergeSameUser(emptyDevice, backup);
  const cloud = { learned: [1, 4], studyTime: 300, completedTests: 6,
    wordProgress: { 1: { status: 'learning', box: 1, correctCount: 1, wrongCount: 0, consecutiveCorrect: 1, lastReviewedAt: NOW } } };
  const final = mergeSameUser(restored, cloud);
  assert.deepEqual([...final.learned].sort(), [1, 2, 3, 4]);
  assert.equal(final.studyTime, 500);
  assert.equal(final.completedTests, 6);
  assert.equal(final.wordProgress[1].box, 2, 'the newer review (from the backup) wins');
});
