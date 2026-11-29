// ==========================================================================
// MYENGLISHLIB - PRACTICE SESSION (pure)
// Một lượt luyện tập: danh sách câu hỏi, đáp án đã chọn, điểm, kết thúc,
// chính sách checkpoint / ôn lại, và trạng thái JSON-safe để khôi phục.
// Không đụng DOM / localStorage — mọi ghi nhận đi qua `recorder`.
// ==========================================================================

const STATE_VERSION = 1;

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const hasValidTargetId = (q) => isPlainObject(q) && typeof q.targetId === 'number' && Number.isFinite(q.targetId);

/** Gọi một hàm của recorder; lỗi bị nuốt và log, không bao giờ ném ra. */
function callRecorder(recorder, method, args) {
  if (!recorder || typeof recorder[method] !== 'function') return undefined;
  try {
    return recorder[method](...args);
  } catch (err) {
    console.warn(`[practice-session] recorder.${method} failed:`, err);
    return undefined;
  }
}

function buildSession({ kind, questions, index, answers, meta, config, result }, recorder) {
  const total = questions.length;
  let currentIndex = index;
  let cachedResult = result;

  const wrongAnswers = () => {
    const list = [];
    answers.forEach((a, i) => {
      if (a && !a.correct) list.push({ index: i, question: clone(questions[i]), payload: clone(a.payload) });
    });
    return list;
  };

  const score = () => answers.reduce((n, a) => n + (a && a.correct ? 1 : 0), 0);

  const session = {
    get kind() { return kind; },
    get meta() { return clone(meta); },
    get config() { return clone(config); },

    current() {
      const a = answers[currentIndex] || null;
      return {
        index: currentIndex,
        total,
        question: total ? clone(questions[currentIndex]) : null,
        answer: a ? { correct: a.correct, payload: clone(a.payload) } : null,
        isLast: currentIndex >= total - 1
      };
    },

    answer(correct, payload = null, details = {}) {
      const existing = answers[currentIndex];
      if (existing) return { correct: existing.correct, recorded: false };
      if (cachedResult || !total) return { correct: !!correct, recorded: false };

      const isCorrect = !!correct;
      answers[currentIndex] = { correct: isCorrect, payload: payload === undefined ? null : clone(payload) };
      const q = questions[currentIndex];
      callRecorder(recorder, 'recordAnswer', [q.targetId, isCorrect, { kind, ...(details || {}) }]);
      return { correct: isCorrect, recorded: true };
    },

    next() {
      if (currentIndex < total - 1) {
        currentIndex++;
        return { done: false };
      }
      return { done: true };
    },

    score,
    /** Số câu đúng liên tiếp tính tới câu hiện tại (0 nếu câu hiện tại sai / chưa trả lời) */
    streak() {
      let n = 0;
      for (let i = currentIndex; i >= 0 && answers[i] && answers[i].correct; i--) n++;
      return n;
    },
    answeredCount:() => answers.reduce((n, a) => n + (a ? 1 : 0), 0),
    wrongAnswers,
    isFinished: () => !!cachedResult,

    finish() {
      if (cachedResult) return clone(cachedResult);

      const s = score();
      const percent = total ? Math.round((s / total) * 100) : 0;
      const isRetry = !!meta.isRetry;
      const isCheckpoint = !!meta.isCheckpoint;
      let checkpoint = null;

      callRecorder(recorder, 'incrementCompletedTests', []);

      if (isCheckpoint && !isRetry && meta.stageId) {
        const cp = callRecorder(recorder, 'finishCheckpoint', [meta.stageId, s, total]);
        checkpoint = cp === undefined ? null : clone(cp);
      } else {
        const attempt = { type: kind };
        if (meta.mode !== undefined) attempt.mode = meta.mode;
        Object.assign(attempt, {
          stage: meta.stageId ?? null,
          score: s,
          total,
          percentage: percent,
          isRetry
        });
        callRecorder(recorder, 'recordAttempt', [attempt]);
      }

      cachedResult = { kind, score: s, total, percent, wrong: wrongAnswers(), isRetry, isCheckpoint, checkpoint };
      return clone(cachedResult);
    },

    retryMeta: () => ({ ...clone(meta), isRetry: true }),
    restartMeta: () => ({ ...clone(meta), isRetry: false }),

    getState() {
      return clone({
        v: STATE_VERSION,
        kind,
        questions,
        index: currentIndex,
        answers,
        meta,
        config,
        result: cachedResult || null
      });
    }
  };

  return session;
}

/**
 * Tạo một Practice Session mới.
 * @param {{kind: string, questions: Array<{targetId: number}>, meta?: object, config?: object, recorder?: object}} opts
 */
export function createPracticeSession({ kind, questions, meta = {}, config = {}, recorder } = {}) {
  if (typeof kind !== 'string' || !kind) throw new TypeError('createPracticeSession: kind is required');
  if (!Array.isArray(questions)) throw new TypeError('createPracticeSession: questions must be an array');
  if (!questions.every(hasValidTargetId)) {
    throw new TypeError('createPracticeSession: every question needs a numeric targetId');
  }

  return buildSession({
    kind,
    questions: clone(questions),
    index: 0,
    answers: questions.map(() => null),
    meta: isPlainObject(meta) ? clone(meta) : {},
    config: isPlainObject(config) ? clone(config) : {},
    result: null
  }, recorder);
}

/**
 * Khôi phục session từ getState(). Trả về null nếu state không hợp lệ / sai phiên bản.
 */
export function restorePracticeSession(state, { recorder } = {}) {
  if (!isPlainObject(state) || state.v !== STATE_VERSION) return null;
  const { kind, questions, index, answers, meta, config, result } = state;

  if (typeof kind !== 'string' || !kind) return null;
  if (!Array.isArray(questions) || !questions.every(hasValidTargetId)) return null;
  if (!Array.isArray(answers) || answers.length !== questions.length) return null;
  if (!answers.every((a) => a === null || (isPlainObject(a) && typeof a.correct === 'boolean'))) return null;
  const maxIndex = Math.max(questions.length - 1, 0);
  if (!Number.isInteger(index) || index < 0 || index > maxIndex) return null;
  if (meta !== undefined && !isPlainObject(meta)) return null;
  if (config !== undefined && !isPlainObject(config)) return null;
  if (result !== undefined && result !== null && !isPlainObject(result)) return null;

  let snapshot;
  try {
    snapshot = clone({ kind, questions, index, answers, meta: meta || {}, config: config || {}, result: result || null });
  } catch {
    return null;
  }
  snapshot.answers = snapshot.answers.map((a) => (a ? { correct: a.correct, payload: a.payload === undefined ? null : a.payload } : null));

  return buildSession(snapshot, recorder);
}
