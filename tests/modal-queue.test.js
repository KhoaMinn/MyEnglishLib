import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { createModalQueue } from '../js/components/modal-queue.js';

// Presenter giả: ghi lại thứ tự hiển thị; test tự gọi queue.closeCurrent().
function setup(presentImpl) {
  const shown = [];
  const queue = createModalQueue((options, meta) => {
    shown.push({ id: options.id, queued: meta.queued });
    if (presentImpl) presentImpl(options, queue);
  });
  return { queue, shown };
}

const ids = (shown) => shown.map(s => s.id);
const track = (promise) => {
  const state = { settled: 0, value: undefined };
  promise.then((v) => { state.settled += 1; state.value = v; });
  return state;
};
const tick = () => new Promise((r) => setImmediate(r));

describe('createModalQueue', () => {
  test('modal đầu hiện ngay, modal thứ hai chờ tới khi modal đầu đóng', async () => {
    const { queue, shown } = setup();
    const a = track(queue.enqueue({ id: 'a' }));
    const b = track(queue.enqueue({ id: 'b' }));
    await tick();

    assert.deepEqual(ids(shown), ['a']);
    assert.equal(a.settled, 0);
    assert.equal(b.settled, 0);

    queue.closeCurrent(true);
    await tick();
    assert.deepEqual(ids(shown), ['a', 'b']);
    assert.deepEqual([a.settled, a.value], [1, true]);
    assert.equal(b.settled, 0);

    queue.closeCurrent(false);
    await tick();
    assert.deepEqual([b.settled, b.value], [1, false]);
    assert.equal(queue.isActive, false);
    assert.equal(queue.size, 0);
  });

  test('FIFO với nhiều modal, mỗi promise settle đúng một lần với đúng giá trị', async () => {
    const { queue, shown } = setup();
    const results = ['a', 'b', 'c', 'd'].map(id => track(queue.enqueue({ id })));
    const answers = [true, false, true, false];
    for (const answer of answers) {
      queue.closeCurrent(answer);
      await tick();
    }
    // Đóng thừa khi hàng đợi đã rỗng: không settle lần hai.
    assert.equal(queue.closeCurrent(true), false);
    await tick();
    assert.deepEqual(ids(shown), ['a', 'b', 'c', 'd']);
    assert.deepEqual(results.map(r => r.value), answers);
    assert.deepEqual(results.map(r => r.settled), [1, 1, 1, 1]);
  });

  test('closeCurrent khi không có modal nào là no-op', () => {
    const { queue } = setup();
    assert.equal(queue.closeCurrent(true), false);
  });

  test('closeCurrent ép giá trị về boolean', async () => {
    const { queue } = setup();
    const a = track(queue.enqueue({ id: 'a' }));
    queue.closeCurrent(undefined);
    await tick();
    assert.equal(a.value, false);
  });

  test('promise modal đầu resolve (và modal đầu hết "đang hiện") trước khi modal hai hiện', async () => {
    const order = [];
    let queue;
    queue = createModalQueue((options) => {
      order.push(`show:${options.id}`);
      if (options.id === 'b') order.push(`active-count:${queue.size}`);
    });
    queue.enqueue({ id: 'a' }).then(() => order.push('resolved:a'));
    queue.enqueue({ id: 'b' });
    queue.closeCurrent(true);
    order.push('after-close');
    await tick();
    // present(b) chạy đồng bộ trong closeCurrent, a đã bị gỡ (size chỉ còn b);
    // handler của a chạy ở microtask kế tiếp.
    assert.deepEqual(order, ['show:a', 'show:b', 'active-count:1', 'after-close', 'resolved:a']);
  });

  test('flag queued: chỉ true với modal phải chờ', async () => {
    const { queue, shown } = setup();
    queue.enqueue({ id: 'a' });
    queue.enqueue({ id: 'b' });
    queue.closeCurrent(true);
    queue.closeCurrent(true);
    queue.enqueue({ id: 'c' }); // hàng đợi rỗng -> hiện ngay
    assert.deepEqual(shown, [
      { id: 'a', queued: false },
      { id: 'b', queued: true },
      { id: 'c', queued: false }
    ]);
  });

  test('re-entrancy: modal mở từ callback sau khi đóng xếp sau modal đã chờ', async () => {
    const { queue, shown } = setup();
    let nested;
    const a = queue.enqueue({ id: 'a' });
    const b = track(queue.enqueue({ id: 'b' }));
    // Mô phỏng onConfirm: đóng a (true) rồi mở modal mới từ callback.
    a.then(() => { nested = track(queue.enqueue({ id: 'nested' })); });
    queue.closeCurrent(true);
    await tick();

    assert.deepEqual(ids(shown), ['a', 'b']);
    assert.equal(nested.settled, 0);

    queue.closeCurrent(true);
    await tick();
    assert.deepEqual(ids(shown), ['a', 'b', 'nested']);
    assert.deepEqual([b.settled, b.value], [1, true]);

    queue.closeCurrent(false);
    await tick();
    assert.deepEqual([nested.settled, nested.value], [1, false]);
  });

  test('re-entrancy: callback đồng bộ ngay sau closeCurrent (onConfirm) xếp hàng đúng', async () => {
    const { queue, shown } = setup();
    queue.enqueue({ id: 'a' });
    const b = track(queue.enqueue({ id: 'b' }));
    // Giống primaryBtn.onclick: đóng modal rồi gọi onConfirm, trong đó mở modal mới.
    queue.closeCurrent(true);
    const fromCallback = track(queue.enqueue({ id: 'from-callback' }));
    await tick();
    assert.deepEqual(ids(shown), ['a', 'b']); // b đang hiện, callback phải chờ
    queue.closeCurrent(true);
    await tick();
    assert.deepEqual(ids(shown), ['a', 'b', 'from-callback']);
    assert.equal(b.value, true);
    assert.equal(fromCallback.settled, 0);
  });

  test('re-entrancy: enqueue ngay trong present() xếp hàng, không chồng lên', async () => {
    let inner;
    const { queue, shown } = setup((options, q) => {
      if (options.id === 'a') inner = track(q.enqueue({ id: 'inner' }));
    });
    const a = track(queue.enqueue({ id: 'a' }));
    assert.deepEqual(ids(shown), ['a']);
    queue.closeCurrent(true);
    await tick();
    assert.deepEqual(ids(shown), ['a', 'inner']);
    assert.equal(a.value, true);
    queue.closeCurrent(true);
    await tick();
    assert.deepEqual([inner.settled, inner.value], [1, true]);
  });

  test('present() tự đóng đồng bộ vẫn tiến hàng đợi đúng', async () => {
    const { queue, shown } = setup((options, q) => {
      if (options.id === 'a') q.closeCurrent(true);
    });
    const a = track(queue.enqueue({ id: 'a' }));
    const b = track(queue.enqueue({ id: 'b' }));
    await tick();
    assert.deepEqual(ids(shown), ['a', 'b']);
    assert.deepEqual([a.settled, a.value], [1, true]);
    assert.equal(b.settled, 0);
    queue.closeCurrent(false);
    await tick();
    assert.deepEqual([b.settled, b.value], [1, false]);
  });

  test('lỗi trong present() resolve false, báo onError và không làm kẹt hàng đợi', async () => {
    const errors = [];
    const shown = [];
    const queue = createModalQueue((options) => {
      shown.push(options.id);
      if (options.id === 'bad') throw new Error('boom');
    }, { onError: (e) => errors.push(e.message) });

    const bad = track(queue.enqueue({ id: 'bad' }));
    const good = track(queue.enqueue({ id: 'good' }));
    await tick();

    assert.deepEqual(shown, ['bad', 'good']);
    assert.deepEqual(errors, ['boom']);
    assert.deepEqual([bad.settled, bad.value], [1, false]);
    assert.equal(good.settled, 0);
    assert.equal(queue.isActive, true);

    queue.closeCurrent(true);
    await tick();
    assert.deepEqual([good.settled, good.value], [1, true]);
  });

  test('nhiều lỗi liên tiếp không bỏ sót modal phía sau; không có onError vẫn ổn', async () => {
    const queue = createModalQueue((options) => {
      if (options.fail) throw new Error('x');
    });
    const p = ['a', 'b', 'c'].map((id, i) => track(queue.enqueue({ id, fail: i < 2 })));
    await tick();
    assert.deepEqual(p.map(r => [r.settled, r.value]), [[1, false], [1, false], [0, undefined]]);
    queue.closeCurrent(true);
    await tick();
    assert.deepEqual([p[2].settled, p[2].value], [1, true]);
  });

  test('present() vừa tự đóng vừa ném lỗi không resolve nhầm mục kế tiếp', async () => {
    const shown = [];
    let queue;
    queue = createModalQueue((options) => {
      shown.push(options.id);
      if (options.id === 'a') {
        queue.closeCurrent(true);
        throw new Error('late');
      }
    });
    const a = track(queue.enqueue({ id: 'a' }));
    const b = track(queue.enqueue({ id: 'b' }));
    await tick();
    assert.deepEqual(shown, ['a', 'b']);
    assert.deepEqual([a.settled, a.value], [1, true]);
    assert.equal(b.settled, 0);
    assert.equal(queue.isActive, true);
  });
});
