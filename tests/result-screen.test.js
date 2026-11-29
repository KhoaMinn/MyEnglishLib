import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { resultLayout } from '../js/components/result-screen.js';
import { CHECKPOINT_PASS_PERCENT, TOTAL_STAGES } from '../js/core/progress/policy.js';

const wrong = (n) => Array.from({ length: n }, (_, i) => ({
  wordId: `w${i}`, word: `word${i}`, pos: 'danh từ', meaning: `nghĩa ${i}`, picked: `sai ${i}`, speakText: `word${i}`
}));

const base = (over = {}) => ({
  kind: 'quiz', score: 0, total: 10, isCheckpoint: false, isRetry: false, stageId: null,
  checkpoint: null, wrongItems: [], restartCount: 10, ...over
});

const labels = (actions) => actions.map(a => a.label);

describe('resultLayout — checkpoint đạt', () => {
  const input = base({
    score: 17, total: 20, isCheckpoint: true, stageId: 3, wrongItems: wrong(3), restartCount: 20,
    checkpoint: { passed: true, percent: 85, nextStage: 4 }
  });

  test('tông, icon, tiêu đề, trạng thái', () => {
    const l = resultLayout(input);
    assert.equal(l.tone, 'high');
    assert.equal(l.icon, 'check');
    assert.equal(l.title, 'Vượt qua Checkpoint Chặng 3');
    assert.deepEqual(l.scoreText, { value: '17', suffix: ' / 20 đúng' });
    assert.deepEqual(l.status, { variant: 'pass', text: `Đạt · cần từ ${CHECKPOINT_PASS_PERCENT}%` });
  });

  test('subtitle có link Sổ từ sai khi có từ sai', () => {
    const l = resultLayout(input);
    assert.equal(l.subtitle, 'Bạn có thể học tiếp Chặng 4 · 3 từ sai đã vào Sổ từ sai');
    assert.deepEqual(l.subtitleLink, { text: 'Sổ từ sai', href: 'mistakes.html' });
    assert.ok(l.subtitle.includes(l.subtitleLink.text));
  });

  test('nút: Sang chặng kế là nút chính, ôn từ sai + đổi thiết lập, link về lộ trình', () => {
    const l = resultLayout(input);
    assert.deepEqual(l.primary, { id: 'next-stage', label: 'Sang Chặng 4', type: 'href', href: 'flashcard.html?stage=4' });
    assert.deepEqual(labels(l.secondary), ['Ôn Lại 3 Từ Sai', 'Đổi Thiết Lập']);
    assert.deepEqual(l.secondary.map(a => a.handler), ['retryWrong', 'reconfigure']);
    assert.equal(l.link.label, 'Về Lộ Trình');
    assert.equal(l.link.href, 'index.html');
    assert.equal(l.showList, true);
    assert.equal(l.listTitle, 'Từ bạn trả lời sai');
  });

  test('không sai câu nào: không link, không ôn lại, ẩn danh sách', () => {
    const l = resultLayout({ ...input, score: 20, wrongItems: [] });
    assert.equal(l.subtitle, 'Bạn có thể học tiếp Chặng 4');
    assert.equal(l.subtitleLink, null);
    assert.deepEqual(labels(l.secondary), ['Đổi Thiết Lập']);
    assert.equal(l.showList, false);
  });

  test('chặng cuối: về lộ trình là nút chính, không lặp link', () => {
    const l = resultLayout({ ...input, stageId: TOTAL_STAGES });
    assert.equal(l.title, `Vượt qua Checkpoint Chặng ${TOTAL_STAGES}`);
    assert.equal(l.subtitle, 'Bạn đã hoàn thành chặng cuối · 3 từ sai đã vào Sổ từ sai');
    assert.deepEqual(l.primary, { id: 'home', label: 'Về Lộ Trình', type: 'href', href: 'index.html' });
    assert.equal(l.link, null);
  });
});

describe('resultLayout — checkpoint chưa đạt', () => {
  const input = base({
    score: 13, total: 20, isCheckpoint: true, stageId: 3, wrongItems: wrong(7), restartCount: 20,
    checkpoint: { passed: false, percent: 65, nextStage: 4 }
  });

  test('tông, icon, tiêu đề, trạng thái với phần trăm làm tròn', () => {
    const l = resultLayout(input);
    assert.equal(l.tone, 'low');
    assert.equal(l.icon, 'retry');
    assert.equal(l.title, 'Chưa qua Checkpoint Chặng 3');
    assert.deepEqual(l.status, { variant: 'fail', text: `65% · cần từ ${CHECKPOINT_PASS_PERCENT}%` });
    assert.equal(resultLayout({ ...input, score: 2, total: 3 }).status.text, `67% · cần từ ${CHECKPOINT_PASS_PERCENT}%`);
  });

  test('subtitle, danh sách, nút', () => {
    const l = resultLayout(input);
    assert.equal(l.subtitle, 'Ôn 7 từ sai rồi làm lại để qua Chặng 3');
    assert.equal(l.subtitleLink, null);
    assert.equal(l.showList, true);
    assert.deepEqual(l.primary, { id: 'retry-wrong', label: 'Ôn Lại 7 Từ Sai', type: 'handler', handler: 'retryWrong' });
    assert.deepEqual(l.secondary, [
      { id: 'restart', label: 'Làm Lại Checkpoint', type: 'handler', handler: 'restart' },
      { id: 'stage-flashcards', label: 'Học Thẻ Chặng 3', type: 'href', href: 'flashcard.html?stage=3' }
    ]);
    assert.equal(l.link.label, 'Về Lộ Trình');
  });
});

describe('resultLayout — luyện tập thường', () => {
  test('ngưỡng tông: <50 low, 50–79 mid, ≥80 high (dưới 50% icon làm lại, còn lại dấu tích)', () => {
    const at = (score) => resultLayout(base({ score, total: 10, wrongItems: wrong(10 - score) }));
    assert.deepEqual([at(4).tone, at(4).icon, at(4).title], ['low', 'retry', 'Cần ôn thêm một chút']);
    assert.deepEqual([at(5).tone, at(5).icon, at(5).title], ['mid', 'check', 'Làm tốt lắm!']);
    assert.deepEqual([at(7).tone, at(7).icon], ['mid', 'check']);
    assert.deepEqual([at(8).tone, at(8).icon, at(8).title], ['high', 'check', 'Xuất sắc!']);
    assert.equal(at(2).status, null);
  });

  test('có từ sai: subtitle + link, ôn lại là nút chính', () => {
    const l = resultLayout(base({ score: 2, wrongItems: wrong(8) }));
    assert.equal(l.subtitle, '8 từ đã vào Sổ từ sai · nhắc ôn lại vào ngày mai');
    assert.deepEqual(l.subtitleLink, { text: 'Sổ từ sai', href: 'mistakes.html' });
    assert.equal(l.primary.label, 'Ôn Lại 8 Từ Vừa Sai');
    assert.equal(l.primary.handler, 'retryWrong');
    assert.deepEqual(labels(l.secondary), ['Làm 10 Câu Khác', 'Đổi Thiết Lập']);
    assert.deepEqual(l.secondary.map(a => a.handler), ['restart', 'reconfigure']);
    assert.equal(l.link.label, 'Về Lộ Trình');
    assert.equal(l.showList, true);
    assert.equal(l.listTitle, 'Từ bạn trả lời sai');
  });

  test('không sai câu nào: làm câu khác là nút chính, học thẻ mới là link-nút', () => {
    const l = resultLayout(base({ score: 10, restartCount: 15 }));
    assert.equal(l.subtitle, 'Không sai câu nào');
    assert.equal(l.subtitleLink, null);
    assert.equal(l.showList, false);
    assert.deepEqual(l.primary, { id: 'restart', label: 'Làm 15 Câu Khác', type: 'handler', handler: 'restart' });
    assert.deepEqual(l.secondary, [
      { id: 'reconfigure', label: 'Đổi Thiết Lập', type: 'handler', handler: 'reconfigure' },
      { id: 'new-flashcards', label: 'Học Thẻ Mới', type: 'href', href: 'flashcard.html' }
    ]);
  });

  test('restartCount thiếu thì dùng total', () => {
    const l = resultLayout(base({ score: 6, total: 6, restartCount: undefined }));
    assert.equal(l.primary.label, 'Làm 6 Câu Khác');
  });

  test('pool còn từ chưa hỏi: nút chính là Làm Tiếp phần còn lại, ghi số còn lại', () => {
    const l = resultLayout(base({ score: 10, total: 10, restartCount: 10, remainingCount: 15 }));
    assert.equal(l.primary.label, 'Làm Tiếp 10 Câu');
    assert.equal(l.subtitle, 'Không sai câu nào · còn 15 từ chưa làm');
  });

  test('lượt cuối ngắn hơn: Làm Tiếp chỉ đếm số còn lại; Scramble gọi là câu', () => {
    const l = resultLayout(base({ kind: 'scramble', score: 3, total: 10, restartCount: 10, remainingCount: 5, wrongItems: wrong(2) }));
    assert.equal(l.secondary[0].label, 'Làm Tiếp 5 Câu');
    assert.match(l.subtitle, /còn 5 câu chưa làm$/);
  });

  test('pool đã hỏi hết (remainingCount 0) hoặc không biết: giữ Làm N Câu Khác', () => {
    assert.equal(resultLayout(base({ score: 10, restartCount: 10, remainingCount: 0 })).primary.label, 'Làm 10 Câu Khác');
    assert.equal(resultLayout(base({ score: 10, restartCount: 10 })).primary.label, 'Làm 10 Câu Khác');
  });

  test('Checkpoint không đổi sang Làm Tiếp dù remainingCount > 0', () => {
    const l = resultLayout(base({ score: 5, total: 7, isCheckpoint: true, isRetry: true, stageId: 3, wrongItems: wrong(2), remainingCount: 40 }));
    assert.equal(l.secondary.find(a => a.id === 'restart').label, 'Làm Lại Checkpoint');
  });

  test('lượt ôn checkpoint (không có kết quả checkpoint): nhãn Làm lại Checkpoint + ghi chú', () => {
    const l = resultLayout(base({ score: 5, total: 7, isCheckpoint: true, isRetry: true, stageId: 3, wrongItems: wrong(2) }));
    assert.equal(l.tone, 'mid');
    assert.equal(l.status, null);
    assert.equal(l.subtitle, '2 từ đã vào Sổ từ sai · nhắc ôn lại vào ngày mai · lượt ôn không tính Checkpoint');
    assert.deepEqual(labels(l.secondary), ['Làm Lại Checkpoint', 'Đổi Thiết Lập']);

    const perfect = resultLayout(base({ score: 7, total: 7, isCheckpoint: true, isRetry: true, stageId: 3 }));
    assert.equal(perfect.subtitle, 'Không sai câu nào · lượt ôn không tính Checkpoint');
    assert.equal(perfect.primary.label, 'Làm Lại Checkpoint');
  });

  test('scramble: tiêu đề danh sách riêng, nhãn ôn lại đếm theo câu', () => {
    const l = resultLayout(base({ kind: 'scramble', score: 3, wrongItems: wrong(2) }));
    assert.equal(l.listTitle, 'Câu bạn xếp sai');
    assert.equal(l.primary.label, 'Ôn Lại 2 Câu Vừa Sai');
    assert.equal(l.subtitle, '2 từ đã vào Sổ từ sai · nhắc ôn lại vào ngày mai');
    assert.deepEqual(labels(l.secondary), ['Làm 10 Câu Khác', 'Đổi Thiết Lập']);
  });

  test('scramble checkpoint: đếm theo câu ở cả đạt và chưa đạt', () => {
    const cp = (passed) => resultLayout(base({
      kind: 'scramble', score: passed ? 17 : 13, total: 20, isCheckpoint: true, stageId: 3, wrongItems: wrong(passed ? 3 : 7),
      checkpoint: { passed, percent: passed ? 85 : 65, nextStage: 4 }
    }));
    const pass = cp(true);
    assert.deepEqual(labels(pass.secondary), ['Ôn Lại 3 Câu Sai', 'Đổi Thiết Lập']);
    assert.equal(pass.subtitle, 'Bạn có thể học tiếp Chặng 4 · 3 từ sai đã vào Sổ từ sai');
    const fail = cp(false);
    assert.equal(fail.primary.label, 'Ôn Lại 7 Câu Sai');
    assert.equal(fail.subtitle, 'Ôn 7 câu sai rồi làm lại để qua Chặng 3');
  });

  test('total = 0 không chia cho 0', () => {
    const l = resultLayout(base({ score: 0, total: 0 }));
    assert.equal(l.tone, 'low');
    assert.deepEqual(l.scoreText, { value: '0', suffix: ' / 0 đúng' });
  });

  test('từ sai thiếu pos/picked/speakText không ảnh hưởng layout', () => {
    const items = [{ wordId: 'a', word: 'apple', pos: '', meaning: 'quả táo', picked: '', speakText: '' }, { word: 'b' }];
    const l = resultLayout(base({ score: 8, wrongItems: items }));
    assert.equal(l.showList, true);
    assert.equal(l.primary.label, 'Ôn Lại 2 Từ Vừa Sai');
  });
});

describe('resultLayout — Sổ từ sai', () => {
  const m = (over) => resultLayout(base({ kind: 'mistakes', ...over }));

  test('có từ khắc phục: subtitle ưu tiên số từ khắc phục, không nhắc "vào Sổ từ sai"', () => {
    const l = m({ score: 6, total: 8, wrongItems: wrong(2), resolvedCount: 3 });
    assert.equal(l.subtitle, 'Đã khắc phục 3 từ');
    assert.equal(l.subtitleLink, null);
    assert.equal(l.primary.label, 'Ôn Lại 2 Từ Vừa Sai');
    assert.deepEqual(labels(l.secondary), ['Luyện Lượt Mới', 'Về Sổ Từ Sai']);
    assert.deepEqual(l.secondary.map(a => a.handler), ['restart', 'backToList']);
    assert.equal(l.link.label, 'Về Lộ Trình');
    assert.equal(l.showList, true);
  });

  test('chưa khắc phục từ nào', () => {
    const l = m({ score: 3, total: 8, wrongItems: wrong(5), resolvedCount: 0 });
    assert.equal(l.subtitle, '5 từ cần luyện thêm');
    assert.equal(l.tone, 'low');
  });

  test('không sai câu nào: Luyện Lượt Mới là nút chính', () => {
    const l = m({ score: 8, total: 8 });
    assert.equal(l.subtitle, 'Không sai câu nào');
    assert.deepEqual(l.primary, { id: 'restart', label: 'Luyện Lượt Mới', type: 'handler', handler: 'restart' });
    assert.deepEqual(labels(l.secondary), ['Về Sổ Từ Sai']);
    assert.equal(l.showList, false);
  });

  test('sổ đã trống (remainingCount 0): không mời luyện lượt mới, nút chính sang thẻ nhớ', () => {
    const l = m({ score: 8, total: 8, resolvedCount: 3, remainingCount: 0 });
    assert.equal(l.subtitle, 'Đã khắc phục 3 từ · Sổ từ sai đã trống');
    assert.deepEqual(l.primary, { id: 'new-flashcards', label: 'Học Thẻ Mới', type: 'href', href: 'flashcard.html' });
    assert.deepEqual(l.secondary, []);
    assert.equal(l.link.label, 'Về Lộ Trình');
    assert.ok(![l.primary, ...l.secondary].some(a => a.handler === 'restart'));
  });

  test('sổ trống, không khắc phục thêm từ nào trong lượt', () => {
    const l = m({ score: 2, total: 2, resolvedCount: 0, remainingCount: 0 });
    assert.equal(l.subtitle, 'Sổ từ sai đã trống');
  });

  test('checkpoint flag bị bỏ qua cho kind mistakes không có kết quả checkpoint', () => {
    const l = m({ score: 8, total: 8, isCheckpoint: true, isRetry: true });
    assert.equal(l.subtitle, 'Không sai câu nào');
  });
});
