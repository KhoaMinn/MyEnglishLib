import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  PRACTICE_TYPES, STATUSES, parseCount, parseStage, parseSetup, resolveCount,
  selectWords, statusSuffix, statusHelp, isRankedWordRain, modeLabel, scopeBadgeText, setupToSearch,
  isDifferentTestRequest
} from '../js/core/practice/setup.js';
import {
  TOTAL_STAGES, CHECKPOINT_PASS_PERCENT, CHECKPOINT_QUESTION_COUNT, DEFAULT_QUESTION_COUNT, RESOLVE_STREAK
} from '../js/core/progress/policy.js';

const DEFAULT_SETUP = {
  type: 'quiz', status: 'all', stage: 'all', count: DEFAULT_QUESTION_COUNT, mode: 'mixed', isCheckpoint: false
};

describe('constants', () => {
  test('types and statuses', () => {
    assert.deepEqual(PRACTICE_TYPES, ['quiz', 'scramble', 'fill-blank', 'word-rain', 'match']);
    assert.deepEqual(STATUSES, ['all', 'due', 'learned', 'unlearned', 'mistakes']);
  });
});

describe('parseCount', () => {
  test("'all' and positive integers", () => {
    assert.equal(parseCount('all'), 'all');
    assert.equal(parseCount(5), 5);
    assert.equal(parseCount('15'), 15);
    assert.equal(parseCount(' 7 '), 7);
  });
  test('bad input → fallback (default DEFAULT_QUESTION_COUNT)', () => {
    for (const v of [0, -3, 2.5, '2.5', '0', '-1', 'abc', '10abc', '', 'ALL', null, undefined, NaN, Infinity, {}, []]) {
      assert.equal(parseCount(v), DEFAULT_QUESTION_COUNT, `parseCount(${String(v)})`);
      assert.equal(parseCount(v, 42), 42);
    }
  });
});

describe('parseStage', () => {
  test('1..TOTAL_STAGES as number', () => {
    assert.equal(parseStage(1), 1);
    assert.equal(parseStage('3'), 3);
    assert.equal(parseStage(String(TOTAL_STAGES)), TOTAL_STAGES);
  });
  test("invalid/missing → 'all'", () => {
    for (const v of ['all', 0, TOTAL_STAGES + 1, '11', -1, '2.5', 'abc', '', null, undefined]) {
      assert.equal(parseStage(v), 'all', `parseStage(${String(v)})`);
    }
  });
});

describe('parseSetup', () => {
  test('empty / null search → defaults', () => {
    assert.deepEqual(parseSetup(null), DEFAULT_SETUP);
    assert.deepEqual(parseSetup(''), DEFAULT_SETUP);
    assert.deepEqual(parseSetup('?'), DEFAULT_SETUP);
  });

  test('accepts string with ?, without ?, and URLSearchParams', () => {
    const expected = { ...DEFAULT_SETUP, type: 'scramble', stage: 4 };
    assert.deepEqual(parseSetup('?type=scramble&stage=4'), expected);
    assert.deepEqual(parseSetup('type=scramble&stage=4'), expected);
    assert.deepEqual(parseSetup(new URLSearchParams('type=scramble&stage=4')), expected);
  });

  test('full valid URL', () => {
    assert.deepEqual(parseSetup('?type=fill-blank&status=learned&stage=2&count=all&mode=en_to_vi'), {
      type: 'fill-blank', status: 'learned', stage: 2, count: 'all', mode: 'en_to_vi', isCheckpoint: false
    });
  });

  test('type: invalid → defaults.type ?? quiz', () => {
    assert.equal(parseSetup('?type=bogus').type, 'quiz');
    assert.equal(parseSetup('?type=bogus', { type: 'word-rain' }).type, 'word-rain');
    assert.equal(parseSetup('', { type: 'scramble' }).type, 'scramble');
    assert.equal(parseSetup('?type=quiz', { type: 'scramble' }).type, 'quiz');
  });

  test('status: ?status=, ?filter= alias, mode=srs → due, invalid → default', () => {
    assert.equal(parseSetup('?status=mistakes').status, 'mistakes');
    assert.equal(parseSetup('?filter=unlearned').status, 'unlearned');
    assert.equal(parseSetup('?status=due&filter=learned').status, 'due');
    assert.equal(parseSetup('?mode=srs').status, 'due');
    assert.equal(parseSetup('?mode=srs&status=learned').status, 'due');
    assert.equal(parseSetup('?status=bogus').status, 'all');
    assert.equal(parseSetup('?status=bogus', { status: 'learned' }).status, 'learned');
  });

  test('stage: parsed, invalid → all, absent → defaults.stage', () => {
    assert.equal(parseSetup('?stage=7').stage, 7);
    assert.equal(parseSetup('?stage=99').stage, 'all');
    assert.equal(parseSetup('?stage=abc', { stage: 3 }).stage, 'all');
    assert.equal(parseSetup('', { stage: 3 }).stage, 3);
    assert.equal(parseSetup('', { stage: '5' }).stage, 5);
  });

  test('count: parsed, invalid → defaults.count ?? DEFAULT', () => {
    assert.equal(parseSetup('?count=25').count, 25);
    assert.equal(parseSetup('?count=all').count, 'all');
    assert.equal(parseSetup('?count=abc').count, DEFAULT_QUESTION_COUNT);
    assert.equal(parseSetup('?count=0', { count: 30 }).count, 30);
    assert.equal(parseSetup('', { count: 'all' }).count, 'all');
  });

  test('mode: ?mode= except checkpoint/srs, else defaults.mode ?? mixed', () => {
    assert.equal(parseSetup('?mode=vi_to_en').mode, 'vi_to_en');
    assert.equal(parseSetup('?mode=srs').mode, 'mixed');
    assert.equal(parseSetup('?mode=srs', { mode: 'en_to_vi' }).mode, 'en_to_vi');
    assert.equal(parseSetup('?mode=checkpoint&stage=2').mode, 'mixed');
    assert.equal(parseSetup('', { mode: 'en_to_vi' }).mode, 'en_to_vi');
  });

  test('checkpoint with a stage → quiz, CHECKPOINT_QUESTION_COUNT', () => {
    for (const q of ['?mode=checkpoint&stage=3', '?checkpoint=1&stage=3', '?checkpoint=true&stage=3']) {
      const s = parseSetup(q + '&type=scramble&count=all');
      assert.equal(s.isCheckpoint, true, q);
      assert.equal(s.type, 'quiz');
      assert.equal(s.count, CHECKPOINT_QUESTION_COUNT);
      assert.equal(s.stage, 3);
    }
  });

  test('checkpoint with stage all / invalid stage is ignored', () => {
    for (const q of ['?mode=checkpoint', '?checkpoint=1&stage=all', '?checkpoint=true&stage=42&type=scramble&count=5']) {
      const s = parseSetup(q);
      assert.equal(s.isCheckpoint, false, q);
      assert.equal(s.stage, 'all');
    }
    const s = parseSetup('?checkpoint=true&stage=42&type=scramble&count=5');
    assert.equal(s.type, 'scramble');
    assert.equal(s.count, 5);
  });

  test('checkpoint=0 / other values do not trigger checkpoint', () => {
    assert.equal(parseSetup('?checkpoint=0&stage=2').isCheckpoint, false);
    assert.equal(parseSetup('?checkpoint=yes&stage=2').isCheckpoint, false);
  });
});

describe('resolveCount', () => {
  test("'all' → available; number → min; never negative", () => {
    assert.equal(resolveCount('all', 37), 37);
    assert.equal(resolveCount(10, 37), 10);
    assert.equal(resolveCount(50, 37), 37);
    assert.equal(resolveCount('20', 5), 5);
    assert.equal(resolveCount(10, 0), 0);
    assert.equal(resolveCount('all', 0), 0);
    assert.equal(resolveCount(10, -4), 0);
    assert.equal(resolveCount('all', -4), 0);
  });
  test('bad count → DEFAULT_QUESTION_COUNT clamp', () => {
    assert.equal(resolveCount('abc', 100), DEFAULT_QUESTION_COUNT);
    assert.equal(resolveCount(0, 100), DEFAULT_QUESTION_COUNT);
    assert.equal(resolveCount(null, 3), 3);
  });
});

describe('selectWords', () => {
  const words = [
    { id: 1, example_en: 'a', example_vi: 'b' },
    { id: 2, example_en: 'a', example_vi: '' },
    { id: 81, example_en: 'a', example_vi: 'b' },
    { id: 82 },
    { id: 3, example_en: 'a', example_vi: 'b' },
    { id: 4, example_en: 'a', example_vi: 'b' }
  ];

  function fakeFilter(impl) {
    const calls = [];
    const fn = (list, status) => {
      calls.push({ ids: list.map(w => w.id), status });
      return impl(list, status);
    };
    return { fn, calls };
  }

  test('no filterByStatus → only type + stage filters', () => {
    assert.deepEqual(selectWords(words, { type: 'quiz', status: 'due', stage: 'all' }).map(w => w.id), [1, 2, 81, 82, 3, 4]);
    assert.deepEqual(selectWords(words, { type: 'quiz', stage: 1 }).map(w => w.id), [1, 2, 3, 4]);
    assert.deepEqual(selectWords(words, { type: 'scramble', stage: 'all' }).map(w => w.id), [1, 81, 3, 4]);
  });

  test('scramble filter runs before filterByStatus, which receives the status', () => {
    const { fn, calls } = fakeFilter(list => list);
    selectWords(words, { type: 'scramble', status: 'learned', stage: 'all' }, { filterByStatus: fn });
    assert.deepEqual(calls, [{ ids: [1, 81, 3, 4], status: 'learned' }]);
  });

  test("'due' order from filterByStatus is kept through the stage filter", () => {
    const { fn, calls } = fakeFilter(list => [...list].reverse()); // most-overdue order
    const out = selectWords(words, { type: 'quiz', status: 'due', stage: 1 }, { filterByStatus: fn });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].status, 'due');
    assert.deepEqual(out.map(w => w.id), [4, 3, 2, 1]);
  });

  test('stage filter applies to the status-filtered list', () => {
    const { fn } = fakeFilter(list => list.filter(w => w.id !== 3));
    const out = selectWords(words, { type: 'fill-blank', status: 'unlearned', stage: '1' }, { filterByStatus: fn });
    assert.deepEqual(out.map(w => w.id), [1, 2, 4]);
  });

  test('returns a new array and does not mutate input', () => {
    const snapshot = words.map(w => ({ ...w }));
    const out = selectWords(words, { type: 'quiz', status: 'all', stage: 'all' });
    assert.notEqual(out, words);
    assert.deepEqual(words, snapshot);
  });

  test('bad inputs → []', () => {
    assert.deepEqual(selectWords(null, { type: 'quiz' }), []);
    assert.deepEqual(selectWords(words, { stage: 1 }, { filterByStatus: () => null }), []);
  });
});

describe('labels', () => {
  test('statusSuffix', () => {
    assert.equal(statusSuffix('due'), ' (Cần ôn SRS)');
    assert.equal(statusSuffix('learned'), ' (Đã học)');
    assert.equal(statusSuffix('unlearned'), ' (Chưa học)');
    assert.equal(statusSuffix('mistakes'), ' (Từ sai)');
    assert.equal(statusSuffix('all'), '');
    assert.equal(statusSuffix(undefined), '');
    assert.equal(statusSuffix('bogus'), '');
  });

  test('modeLabel', () => {
    assert.equal(modeLabel('quiz', 'en_to_vi'), 'Anh ➔ Việt');
    assert.equal(modeLabel('quiz', 'vi_to_en'), 'Việt ➔ Anh');
    assert.equal(modeLabel('quiz', 'mixed'), 'Hỗn hợp');
    assert.equal(modeLabel('quiz', undefined), 'Hỗn hợp');
    assert.equal(modeLabel('scramble', 'vi_to_en'), 'Việt ➔ Anh');
    assert.equal(modeLabel('scramble', 'en_to_vi'), 'Anh ➔ Việt');
    assert.equal(modeLabel('scramble', 'mixed'), 'Xáo trộn');
    assert.equal(modeLabel('fill-blank', 'anything'), '4 lựa chọn');
    assert.equal(modeLabel('word-rain', 'mixed'), 'Mưa Từ');
    assert.equal(modeLabel('bogus', 'mixed'), '');
  });
});

describe('scopeBadgeText', () => {
  const base = { ...DEFAULT_SETUP };

  test('quiz', () => {
    assert.equal(scopeBadgeText(base, 10), `Toàn bộ ${TOTAL_STAGES} chặng • Trắc nghiệm (Hỗn hợp) • 10 câu`);
    assert.equal(
      scopeBadgeText({ ...base, stage: 3, status: 'due', mode: 'en_to_vi', count: 'all' }, 42),
      'Chặng 3 (Cần ôn SRS) • Trắc nghiệm (Anh ➔ Việt) • Tất cả 42 câu'
    );
  });

  test('totalStages option replaces the literal', () => {
    assert.equal(scopeBadgeText(base, 5, { totalStages: 12 }), 'Toàn bộ 12 chặng • Trắc nghiệm (Hỗn hợp) • 5 câu');
  });

  test('quiz checkpoint uses countNum and CHECKPOINT_PASS_PERCENT', () => {
    const cp = { ...base, stage: 4, count: CHECKPOINT_QUESTION_COUNT, isCheckpoint: true, status: 'due' };
    assert.equal(
      scopeBadgeText(cp, 17),
      `Checkpoint Chặng 4 • 17 câu • Đạt ${CHECKPOINT_PASS_PERCENT}%`
    );
    // count 'all' on a checkpoint never prints "Tất cả"
    assert.ok(!scopeBadgeText({ ...cp, count: 'all' }, 17).includes('Tất cả'));
    // no emoji icons (§1 of the UI style guide)
    assert.ok(!/\p{Extended_Pictographic}/u.test(scopeBadgeText(cp, 17)));
  });

  test('scramble', () => {
    assert.equal(
      scopeBadgeText({ ...base, type: 'scramble', stage: 2, status: 'learned', mode: 'vi_to_en' }, 8),
      'Chặng 2 (Đã học) • Ghép câu (Việt ➔ Anh) • 8 câu'
    );
    assert.equal(
      scopeBadgeText({ ...base, type: 'scramble', mode: 'mixed', count: 'all', status: 'mistakes' }, 3),
      `Toàn bộ ${TOTAL_STAGES} chặng (Từ sai) • Ghép câu (Xáo trộn) • Tất cả 3 câu`
    );
  });

  test('fill-blank', () => {
    assert.equal(
      scopeBadgeText({ ...base, type: 'fill-blank', stage: 9, status: 'unlearned' }, 10),
      'Chặng 9 (Chưa học) • Điền từ 4 lựa chọn • 10 câu'
    );
  });

  test('word-rain', () => {
    assert.equal(
      scopeBadgeText({ ...base, type: 'word-rain', stage: 1 }, 80),
      'Chặng 1 • Mưa Từ • 80 từ'
    );
  });

  test('match', () => {
    assert.equal(
      scopeBadgeText({ ...base, type: 'match', stage: 1 }, 80),
      'Chặng 1 • Ghép Cặp • 80 từ'
    );
    assert.equal(modeLabel('match', 'mixed'), 'Ghép Cặp');
  });
});

describe('setupToSearch', () => {
  test('example from contract', () => {
    assert.equal(
      setupToSearch({ type: 'quiz', status: 'due', stage: 3, count: 'all', mode: 'mixed', isCheckpoint: false }),
      'type=quiz&status=due&stage=3&count=all'
    );
    assert.equal(
      setupToSearch({ type: 'quiz', status: 'due', stage: 3, count: 'all', mode: 'en_to_vi', isCheckpoint: false }),
      'type=quiz&status=due&stage=3&count=all&mode=en_to_vi'
    );
  });

  test('defaults omitted', () => {
    assert.equal(setupToSearch(DEFAULT_SETUP), 'type=quiz');
  });

  test('checkpoint → mode=checkpoint, count omitted', () => {
    assert.equal(
      setupToSearch({ type: 'quiz', status: 'all', stage: 5, count: CHECKPOINT_QUESTION_COUNT, mode: 'mixed', isCheckpoint: true }),
      'type=quiz&stage=5&mode=checkpoint'
    );
  });

  test('round-trip parseSetup(setupToSearch(x)) for valid setups', () => {
    const setups = [];
    for (const type of PRACTICE_TYPES) {
      for (const status of STATUSES) {
        for (const stage of ['all', 1, TOTAL_STAGES]) {
          for (const count of ['all', DEFAULT_QUESTION_COUNT, 1, 50]) {
            for (const mode of ['mixed', 'en_to_vi', 'vi_to_en']) {
              setups.push({ type, status, stage, count, mode, isCheckpoint: false });
            }
          }
        }
      }
    }
    for (const status of STATUSES) {
      for (let stage = 1; stage <= TOTAL_STAGES; stage++) {
        setups.push({ type: 'quiz', status, stage, count: CHECKPOINT_QUESTION_COUNT, mode: 'mixed', isCheckpoint: true });
      }
    }
    for (const s of setups) {
      const q = setupToSearch(s);
      assert.deepEqual(parseSetup(q), s, q);
      assert.deepEqual(parseSetup('?' + q), s, q);
    }
  });
});

describe('statusHelp / isRankedWordRain', () => {
  test('mọi trạng thái đều có lời giải thích, trạng thái lạ rơi về "all"', () => {
    for (const s of STATUSES) assert.ok(statusHelp(s).length > 10, s);
    assert.equal(statusHelp('bogus'), statusHelp('all'));
  });
  test('giải thích "từ sai" dùng đúng ngưỡng gỡ khỏi sổ', () => {
    assert.match(statusHelp('mistakes'), new RegExp(`${RESOLVE_STREAK} lần`));
  });
  test('chỉ "Tất cả" + "Tất cả chặng" mới tính xếp hạng', () => {
    assert.equal(isRankedWordRain({ stage: 'all', status: 'all' }), true);
    assert.equal(isRankedWordRain({ stage: 3, status: 'all' }), false);
    assert.equal(isRankedWordRain({ stage: 'all', status: 'due' }), false);
    assert.equal(isRankedWordRain(), false);
  });
});

describe('isDifferentTestRequest', () => {
  const saved = (over = {}, meta = { mode: 'mixed' }) => ({
    type: 'quiz', status: 'all', stage: 3, count: 10, submode: 'mixed',
    engineState: { v: 2, kind: 'quiz', session: { meta } }, ...over
  });
  const checkpoint = () => saved({ count: CHECKPOINT_QUESTION_COUNT }, { isCheckpoint: true, stageId: 3, mode: 'mixed' });

  test('no saved test or no setup params (plain F5) → same test', () => {
    assert.equal(isDifferentTestRequest('?type=quiz', null), false);
    assert.equal(isDifferentTestRequest('', saved()), false);
    assert.equal(isDifferentTestRequest('?autostart=1', checkpoint()), false);
  });

  test('checkpoint link vs a normal practice test of the same stage → different', () => {
    assert.equal(isDifferentTestRequest('?mode=checkpoint&stage=3&autostart=1', saved()), true);
    assert.equal(isDifferentTestRequest('?checkpoint=1&stage=3', saved()), true);
  });

  test('checkpoint link vs the same checkpoint → same; other stage → different', () => {
    assert.equal(isDifferentTestRequest('?mode=checkpoint&stage=3&autostart=1', checkpoint()), false);
    assert.equal(isDifferentTestRequest('?mode=checkpoint&stage=3', checkpoint()), false);
    assert.equal(isDifferentTestRequest('?mode=checkpoint&stage=4&autostart=1', checkpoint()), true);
  });

  test('practice link while a checkpoint is saved → different', () => {
    assert.equal(isDifferentTestRequest('?type=quiz&stage=3&mode=en_to_vi', checkpoint()), true);
    assert.equal(isDifferentTestRequest('?stage=3', checkpoint()), true);
    assert.equal(isDifferentTestRequest('?mode=srs&autostart=1', checkpoint()), true);
  });

  test('question mode, type, stage, status, count compared only when given', () => {
    assert.equal(isDifferentTestRequest('?type=quiz&stage=3&mode=en_to_vi', saved()), true);
    assert.equal(isDifferentTestRequest('?type=quiz&stage=3&mode=mixed', saved()), false);
    assert.equal(isDifferentTestRequest('?type=quiz&stage=3', saved({ submode: 'vi_to_en' })), false);
    assert.equal(isDifferentTestRequest('?type=scramble&stage=3', saved()), true);
    assert.equal(isDifferentTestRequest('?stage=4', saved()), true);
    assert.equal(isDifferentTestRequest('?stage=3', saved()), false);
    assert.equal(isDifferentTestRequest('?status=due', saved()), true);
    assert.equal(isDifferentTestRequest('?mode=srs&autostart=1', saved()), true);
    assert.equal(isDifferentTestRequest('?mode=srs', saved({ status: 'due' })), false);
    assert.equal(isDifferentTestRequest('?filter=all', saved()), false);
    assert.equal(isDifferentTestRequest('?count=20', saved()), true);
    assert.equal(isDifferentTestRequest('?count=10', saved()), false);
    assert.equal(isDifferentTestRequest('?count=all', saved({ count: 'all' })), false);
  });

  test('checkpoint wanted without a stage is not a checkpoint (parseSetup rule)', () => {
    assert.equal(isDifferentTestRequest('?mode=checkpoint', saved()), false);
    assert.equal(isDifferentTestRequest('?mode=checkpoint', checkpoint()), true);
  });
});

describe('setupToSearch → isDifferentTestRequest (URL written when a test starts)', () => {
  test('F5 with the URL of the running test matches the saved test', () => {
    const setups = [
      { ...DEFAULT_SETUP },
      { type: 'scramble', status: 'learned', stage: 2, count: 'all', mode: 'vi_to_en', isCheckpoint: false },
      { type: 'fill-blank', status: 'due', stage: 'all', count: 20, mode: '4choices', isCheckpoint: false },
      { type: 'quiz', status: 'all', stage: 3, count: CHECKPOINT_QUESTION_COUNT, mode: 'mixed', isCheckpoint: true }
    ];
    for (const s of setups) {
      const saved = {
        type: s.type, status: s.status, stage: s.stage, count: s.count, submode: s.mode,
        engineState: { session: { meta: s.isCheckpoint ? { isCheckpoint: true, stageId: s.stage } : {} } }
      };
      const search = setupToSearch(s);
      assert.ok(!search.includes('autostart'), search);
      assert.equal(isDifferentTestRequest(search, saved), false, search);
    }
  });
});
