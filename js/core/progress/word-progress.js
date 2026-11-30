// Word Progress core: pure Leitner/SRS rules + a cached store over a sync adapter.
// Runs in plain Node — no window, localStorage or DOM. Imports only policy.js.

import {
  DAY_MS,
  WORD_STATUS,
  INTERVAL_DAYS,
  MAX_BOX,
  MASTERED_BOX,
  RESOLVE_STREAK
} from './policy.js';

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export function emptyRecord() {
  return {
    status: WORD_STATUS.NEW,
    box: 0,
    dueAt: null,
    correctCount: 0,
    wrongCount: 0,
    consecutiveCorrect: 0,
    lastReviewedAt: null,
    lastWrongAt: null,
    firstLearnedAt: null,
    resolvedManually: false
  };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Copy of `record` with every missing/undefined field filled from emptyRecord(). Extra fields are kept. */
function normalizeRecord(record) {
  const base = emptyRecord();
  if (!isPlainObject(record)) return base;
  const out = { ...record };
  for (const key of Object.keys(base)) {
    if (out[key] === undefined) out[key] = base[key];
  }
  return out;
}

const intervalMs = (box) => (INTERVAL_DAYS[box] || 1) * DAY_MS;

/**
 * Apply one learning outcome ('view' | 'correct' | 'wrong') to a record.
 * Returns a NEW record; the input is never mutated. Unknown outcomes return a normalized copy.
 */
export function applyOutcome(record, outcome, now) {
  const rec = normalizeRecord(record);

  if (outcome === 'view') {
    if (rec.status === WORD_STATUS.NEW) {
      rec.status = WORD_STATUS.LEARNING;
      rec.box = 1;
      rec.dueAt = now + intervalMs(1);
      rec.firstLearnedAt = now;
    }
    rec.lastReviewedAt = now;
    return rec;
  }

  if (outcome === 'correct') {
    rec.correctCount = (rec.correctCount || 0) + 1;
    rec.consecutiveCorrect = (rec.consecutiveCorrect || 0) + 1;
    rec.lastReviewedAt = now;
    if (!rec.firstLearnedAt) rec.firstLearnedAt = now;

    if (rec.status === WORD_STATUS.NEW) {
      rec.status = WORD_STATUS.LEARNING;
      rec.box = 1;
      rec.dueAt = now + intervalMs(1);
    } else if (rec.dueAt == null || now >= rec.dueAt) {
      // Due: promote one Leitner box.
      rec.box = Math.min((rec.box || 1) + 1, MAX_BOX);
      rec.status = rec.box >= MASTERED_BOX ? WORD_STATUS.MASTERED : WORD_STATUS.REVIEW;
      rec.dueAt = now + intervalMs(rec.box);
    }
    // else: answered before it was due (cramming) → box/status/dueAt unchanged.
    return rec;
  }

  if (outcome === 'wrong') {
    rec.wrongCount = (rec.wrongCount || 0) + 1;
    rec.consecutiveCorrect = 0;
    rec.lastWrongAt = now;
    rec.lastReviewedAt = now;
    rec.status = WORD_STATUS.LEARNING;
    rec.box = 1;
    rec.dueAt = now + intervalMs(1);
    if (!rec.firstLearnedAt) rec.firstLearnedAt = now;
    return rec;
  }

  return rec;
}

export function isLearnedRecord(rec) {
  return !!rec && !!rec.status && rec.status !== WORD_STATUS.NEW;
}

export function isMistakeActive(rec) {
  return !!rec && (rec.wrongCount || 0) > 0 && (rec.consecutiveCorrect || 0) < RESOLVE_STREAK;
}

export function isDue(rec, now) {
  if (!isLearnedRecord(rec)) return false;
  if (rec.dueAt) return rec.dueAt <= now;
  return !!rec.lastReviewedAt && now - rec.lastReviewedAt >= DAY_MS;
}

export function overdueMs(rec, now) {
  if (!rec) return 0;
  if (rec.dueAt) return now - rec.dueAt;
  return rec.lastReviewedAt ? now - rec.lastReviewedAt : 0;
}

// ---------------------------------------------------------------------------
// Cached store
// ---------------------------------------------------------------------------

/** Number id, or null when invalid (0, NaN, negative, non-integer, garbage). */
function toId(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const byIdAsc = (a, b) => a - b;

/**
 * @param {{ adapter: {
 *   readProgress(): object, writeProgress(map: object): void,
 *   readLearnedList(): Array, writeLearnedList(ids: number[]): void
 * }, now?: () => number }} options
 */
export function createWordProgress({ adapter, now = () => Date.now() } = {}) {
  if (!adapter) throw new Error('createWordProgress: adapter is required');

  /** @type {null | { records: Map<number, object>, legacy: number[], legacySet: Set<number>, learned: Set<number> }} */
  let cache = null;

  function load() {
    if (cache) return cache;

    let rawMap;
    try { rawMap = adapter.readProgress(); } catch { rawMap = null; }
    let rawList;
    try { rawList = adapter.readLearnedList(); } catch { rawList = null; }

    const records = new Map();
    if (isPlainObject(rawMap)) {
      for (const [key, rec] of Object.entries(rawMap)) {
        const id = toId(key);
        if (id !== null && isPlainObject(rec)) records.set(id, { ...rec });
      }
    }

    const legacy = [];
    const legacySet = new Set();
    if (Array.isArray(rawList)) {
      for (const item of rawList) {
        const id = toId(item);
        if (id !== null && !legacySet.has(id)) {
          legacySet.add(id);
          legacy.push(id);
        }
      }
    }

    // Insertion order mirrors storage.getLearnedWords(): legacy list first, then progress map.
    const learned = new Set(legacy);
    for (const id of [...records.keys()].sort(byIdAsc)) {
      if (isLearnedRecord(records.get(id))) learned.add(id);
    }

    cache = { records, legacy, legacySet, learned };
    return cache;
  }

  function mapSnapshot(records) {
    const out = {};
    for (const id of [...records.keys()].sort(byIdAsc)) out[id] = { ...records.get(id) };
    return out;
  }

  function get(id) {
    const numId = toId(id);
    if (numId === null) return emptyRecord();
    const rec = load().records.get(numId);
    return rec ? { ...rec } : emptyRecord();
  }

  function all() {
    return mapSnapshot(load().records);
  }

  function isLearned(id) {
    const numId = toId(id);
    return numId !== null && load().learned.has(numId);
  }

  function record(id, outcome) {
    const numId = toId(id);
    if (numId === null) return null;

    const c = load();
    const wasLearned = c.learned.has(numId);
    const next = applyOutcome(c.records.get(numId) || null, outcome, now());

    c.records.set(numId, next);
    try { adapter.writeProgress(mapSnapshot(c.records)); } catch { /* cache stays authoritative */ }

    if ((outcome === 'view' || outcome === 'correct') && !c.legacySet.has(numId)) {
      c.legacySet.add(numId);
      c.legacy.push(numId);
      try { adapter.writeLearnedList([...c.legacy]); } catch { /* ignore */ }
    }

    if (c.legacySet.has(numId) || isLearnedRecord(next)) c.learned.add(numId);
    else c.learned.delete(numId);

    const newlyLearned = !wasLearned && c.learned.has(numId);
    return { record: { ...next }, newlyLearned };
  }

  function learnedIds() {
    return [...load().learned];
  }

  function learnedCount() {
    return load().learned.size;
  }

  function dueIds() {
    const t = now();
    const due = [];
    for (const [id, rec] of load().records) {
      if (isDue(rec, t)) due.push({ id, overdue: overdueMs(rec, t) });
    }
    due.sort((a, b) => (b.overdue - a.overdue) || (a.id - b.id));
    return due.map((d) => d.id);
  }

  function mistakeIds() {
    const ids = [];
    for (const [id, rec] of load().records) {
      if (isMistakeActive(rec)) ids.push(id);
    }
    return ids.sort(byIdAsc);
  }

  function mistakes() {
    const { records } = load();
    const list = [];
    for (const id of [...records.keys()].sort(byIdAsc)) {
      const rec = records.get(id);
      if ((rec.wrongCount || 0) > 0) {
        list.push({ id, ...rec, isResolved: (rec.consecutiveCorrect || 0) >= RESOLVE_STREAK });
      }
    }
    return list;
  }

  function mistakeStats() {
    let total = 0;
    let active = 0;
    let resolved = 0;
    for (const rec of load().records.values()) {
      if ((rec.wrongCount || 0) > 0) {
        total++;
        if ((rec.consecutiveCorrect || 0) >= RESOLVE_STREAK) resolved++;
        else active++;
      }
    }
    return { total, active, resolved };
  }

  function filterByStatus(items, status, getId = (x) => x.id) {
    const list = Array.isArray(items) ? items : [];
    const c = load();
    const idOf = (item) => toId(getId(item));

    switch (status) {
      case 'learned':
        return list.filter((item) => { const id = idOf(item); return id !== null && c.learned.has(id); });
      case 'unlearned':
        return list.filter((item) => { const id = idOf(item); return id === null || !c.learned.has(id); });
      case 'mistakes':
        return list.filter((item) => { const id = idOf(item); return id !== null && isMistakeActive(c.records.get(id)); });
      case 'due': {
        const t = now();
        const due = [];
        for (const item of list) {
          const id = idOf(item);
          const rec = id === null ? undefined : c.records.get(id);
          if (isDue(rec, t)) due.push({ item, overdue: overdueMs(rec, t) });
        }
        due.sort((a, b) => b.overdue - a.overdue); // stable: ties keep input order
        return due.map((d) => d.item);
      }
      default:
        return list.slice();
    }
  }

  function invalidate() {
    cache = null;
  }

  return {
    get,
    all,
    record,
    isLearned,
    learnedIds,
    learnedCount,
    dueIds,
    mistakeIds,
    mistakes,
    mistakeStats,
    filterByStatus,
    invalidate
  };
}
