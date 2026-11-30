// Practice Setup: URL parsing, word selection, count clamp, labels. Pure — safe in plain Node.
import { wordsInStage, getStage, stageParam } from './stages.js';
import {
  TOTAL_STAGES,
  CHECKPOINT_PASS_PERCENT,
  CHECKPOINT_QUESTION_COUNT,
  DEFAULT_QUESTION_COUNT,
  RESOLVE_STREAK
} from '../progress/policy.js';

export const PRACTICE_TYPES = ['quiz', 'scramble', 'fill-blank', 'word-rain', 'match'];
export const STATUSES = ['all', 'due', 'learned', 'unlearned', 'mistakes'];

const DEFAULT_MODE = 'mixed';

function toPositiveInt(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    const n = Number(value);
    return n > 0 ? n : null;
  }
  return null;
}

/** 'all' → 'all'; positive integer (number or numeric string) → int; else fallback. */
export function parseCount(value, fallback = DEFAULT_QUESTION_COUNT) {
  if (value === 'all') return 'all';
  const n = toPositiveInt(value);
  return n === null ? fallback : n;
}

/** 'all' | số chặng có trong lộ trình (nhận cả key, ví dụ 'a2_advance' → 11); sai/thiếu → 'all'. */
export function parseStage(value) {
  const stg = getStage(value);
  return stg ? stg.stage : 'all';
}

function toParams(search) {
  if (search instanceof URLSearchParams) return search;
  if (typeof search === 'string') return new URLSearchParams(search);
  return new URLSearchParams();
}

/** → { type, status, stage, count, mode, isCheckpoint } */
export function parseSetup(search, defaults = {}) {
  const params = toParams(search);
  const d = defaults || {};

  const typeParam = params.get('type');
  const defaultType = PRACTICE_TYPES.includes(d.type) ? d.type : 'quiz';
  let type = PRACTICE_TYPES.includes(typeParam) ? typeParam : defaultType;

  const modeParam = params.get('mode');
  const statusParam = params.get('status') || params.get('filter');
  let status = STATUSES.includes(d.status) ? d.status : 'all';
  if (STATUSES.includes(statusParam)) status = statusParam;
  if (modeParam === 'srs') status = 'due';

  const stage = params.has('stage') ? parseStage(params.get('stage')) : parseStage(d.stage ?? 'all');

  const countFallback = parseCount(d.count ?? DEFAULT_QUESTION_COUNT, DEFAULT_QUESTION_COUNT);
  let count = params.has('count') ? parseCount(params.get('count'), countFallback) : countFallback;

  const mode = modeParam && modeParam !== 'checkpoint' && modeParam !== 'srs'
    ? modeParam
    : (d.mode || DEFAULT_MODE);

  const checkpointParam = params.get('checkpoint');
  const wantsCheckpoint = modeParam === 'checkpoint'
    || checkpointParam === '1' || checkpointParam === 'true'
    || d.isCheckpoint === true;

  // Fix: a checkpoint needs a concrete stage — checkpoint with stage 'all' is ignored.
  const isCheckpoint = wantsCheckpoint && typeof stage === 'number';
  if (isCheckpoint) {
    type = 'quiz';
    count = CHECKPOINT_QUESTION_COUNT;
  }

  return { type, status, stage, count, mode, isCheckpoint };
}

const SETUP_PARAMS = ['type', 'stage', 'status', 'filter', 'mode', 'count', 'checkpoint'];

/**
 * Does the URL ask for a different test than the saved unfinished one?
 * Only the params the URL actually gives are compared; no setup params (plain F5) → false.
 * Checkpoint vs normal practice always differs, even on the same stage.
 * `saved` is the myenglishlib_active_test record: { type, status, stage, count, submode, engineState }.
 */
export function isDifferentTestRequest(search, saved) {
  if (!saved || typeof saved !== 'object') return false;
  const params = toParams(search);
  if (!SETUP_PARAMS.some(k => params.has(k))) return false;

  const req = parseSetup(params);
  const savedCheckpoint = !!saved.engineState?.session?.meta?.isCheckpoint;
  const savedStage = parseStage(saved.stage ?? 'all');

  if (req.isCheckpoint || savedCheckpoint) {
    return req.isCheckpoint !== savedCheckpoint || req.stage !== savedStage;
  }

  const modeParam = params.get('mode');
  if (params.has('type') && req.type !== saved.type) return true;
  if (params.has('stage') && req.stage !== savedStage) return true;
  if ((params.has('status') || params.has('filter') || modeParam === 'srs') && req.status !== (saved.status || 'all')) return true;
  if (modeParam && modeParam !== 'srs' && modeParam !== 'checkpoint' && req.mode !== saved.submode) return true;
  if (params.has('count') && String(req.count) !== String(saved.count)) return true;
  return false;
}

/** Number of questions actually played: 'all' → available; else min(count, available); ≥ 0. */
export function resolveCount(count, available) {
  const avail = Math.max(0, Math.floor(Number(available) || 0));
  const c = parseCount(count);
  if (c === 'all') return avail;
  return Math.max(0, Math.min(c, avail));
}

/**
 * Words used by an exercise: scramble needs examples → status filter (injected) → stage range.
 * Order from filterByStatus (e.g. 'due' overdue order) is preserved. Returns a new array.
 */
export function selectWords(words, { type, status, stage } = {}, { filterByStatus } = {}) {
  let list = Array.isArray(words) ? [...words] : [];
  if (type === 'scramble') {
    list = list.filter(w => w && w.example_en && w.example_vi);
  }
  if (typeof filterByStatus === 'function') {
    const filtered = filterByStatus(list, status);
    list = Array.isArray(filtered) ? filtered : [];
  }
  return wordsInStage(list, stage);
}

const STATUS_SUFFIX = {
  due: ' (Cần ôn SRS)',
  learned: ' (Đã học)',
  unlearned: ' (Chưa học)',
  mistakes: ' (Từ sai)'
};

export function statusSuffix(status) {
  return STATUS_SUFFIX[status] || '';
}

const STATUS_HELP = {
  all: 'Mọi từ trong chặng đã chọn.',
  due: 'Từ đã đến hạn ôn lại hôm nay.',
  learned: 'Từ bạn đã mở thẻ hoặc đã trả lời.',
  unlearned: 'Từ bạn chưa gặp.',
  mistakes: `Từ từng sai, đúng ${RESOLVE_STREAK} lần liên tiếp mới được gỡ.`
};

/** Một câu giải thích ý nghĩa của từng trạng thái học (hiện dưới nhóm chip "Lộ Trình Bài Học"). */
export function statusHelp(status) {
  return STATUS_HELP[status] || STATUS_HELP.all;
}

/**
 * Lượt Mưa Từ một mình chỉ lên bảng xếp hạng khi chơi toàn bộ từ vựng
 * (cùng độ khó cho mọi người). Cùng điều kiện với `ranked` trong test-page.
 */
export function isRankedWordRain({ stage, status } = {}) {
  return stage === 'all' && status === 'all';
}

export function modeLabel(type, mode) {
  switch (type) {
    case 'quiz':
      if (mode === 'en_to_vi') return 'Anh ➔ Việt';
      if (mode === 'vi_to_en') return 'Việt ➔ Anh';
      return 'Hỗn hợp';
    case 'scramble':
      if (mode === 'vi_to_en') return 'Việt ➔ Anh';
      if (mode === 'en_to_vi') return 'Anh ➔ Việt';
      return 'Xáo trộn';
    case 'fill-blank':
      return '4 lựa chọn';
    case 'word-rain':
      return 'Mưa Từ';
    case 'match':
      return 'Ghép Cặp';
    default:
      return '';
  }
}

/** Scope badge shown above the running exercise (same strings as test-page startTest). */
export function scopeBadgeText(setup, countNum, { totalStages = TOTAL_STAGES } = {}) {
  const { type, status, stage, count, mode, isCheckpoint } = setup || {};

  let stageLabel = stage === 'all' || stage == null ? `Toàn bộ ${totalStages} chặng` : `Chặng ${stage}`;
  if (isCheckpoint) stageLabel = `Checkpoint Chặng ${stage}`;
  else stageLabel += statusSuffix(status);

  const countText = count === 'all' && !isCheckpoint ? `Tất cả ${countNum} câu` : `${countNum} câu`;

  if (type === 'quiz') {
    return isCheckpoint
      ? `Checkpoint Chặng ${stage} • ${countNum} câu • Đạt ${CHECKPOINT_PASS_PERCENT}%`
      : `${stageLabel} • Trắc nghiệm (${modeLabel('quiz', mode)}) • ${countText}`;
  }
  if (type === 'scramble') {
    return `${stageLabel} • Ghép câu (${modeLabel('scramble', mode)}) • ${countText}`;
  }
  if (type === 'word-rain') {
    return `${stageLabel} • Mưa Từ • ${countNum} từ`;
  }
  if (type === 'match') {
    return `${stageLabel} • Ghép Cặp • ${countNum} từ`;
  }
  return `${stageLabel} • Điền từ 4 lựa chọn • ${countText}`;
}

/** Inverse of parseSetup (defaults omitted). Checkpoint → mode=checkpoint (count/mode implied). */
export function setupToSearch(setup) {
  const s = setup || {};
  const params = new URLSearchParams();
  params.set('type', s.isCheckpoint ? 'quiz' : (PRACTICE_TYPES.includes(s.type) ? s.type : 'quiz'));
  if (s.status && s.status !== 'all') params.set('status', s.status);
  if (s.stage != null && s.stage !== 'all') params.set('stage', stageParam(s.stage) ?? String(s.stage));
  if (s.isCheckpoint) {
    params.set('mode', 'checkpoint');
  } else {
    if (s.count != null && s.count !== DEFAULT_QUESTION_COUNT) params.set('count', String(s.count));
    if (s.mode && s.mode !== DEFAULT_MODE) params.set('mode', s.mode);
  }
  return params.toString();
}
