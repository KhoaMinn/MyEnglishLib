import { test } from 'node:test';
import assert from 'node:assert/strict';

// Tiny fake document: only addEventListener is used by dropdowns.js.
const listeners = { click: [], keydown: [] };
globalThis.document = {
  addEventListener(type, fn) { (listeners[type] ||= []).push(fn); }
};
const fire = (type, event) => listeners[type].forEach(fn => fn(event));

const { registerDropdown, openDropdown, closeDropdown, closeAllDropdowns } =
  await import('../js/components/dropdowns.js');

function fakeDropdown(id) {
  const root = { inside: new Set(), contains(t) { return t === root || root.inside.has(t); } };
  const d = { id, open: false, closes: [], root };
  d.unregister = registerDropdown({
    id,
    root,
    isOpen: () => d.open,
    open: () => { d.open = true; },
    close: (reason) => { d.open = false; d.closes.push(reason); }
  });
  return d;
}

test('openDropdown closes the others with reason "other" and opens the target', () => {
  const a = fakeDropdown('t1-a');
  const b = fakeDropdown('t1-b');
  openDropdown('t1-a');
  assert.equal(a.open, true);
  openDropdown('t1-b');
  assert.equal(a.open, false);
  assert.deepEqual(a.closes, ['other']);
  assert.equal(b.open, true);
  assert.deepEqual(b.closes, []);
  a.unregister(); b.unregister();
});

test('click outside closes, click inside keeps it open', () => {
  const a = fakeDropdown('t2-a');
  const insideTarget = {};
  a.root.inside.add(insideTarget);
  openDropdown('t2-a');
  fire('click', { target: insideTarget });
  assert.equal(a.open, true);
  fire('click', { target: {} });
  assert.equal(a.open, false);
  assert.deepEqual(a.closes, ['outside']);
  a.unregister();
});

test('Escape closes every open dropdown with reason "escape"; other keys do nothing', () => {
  const a = fakeDropdown('t3-a');
  openDropdown('t3-a');
  fire('keydown', { key: 'Enter' });
  assert.equal(a.open, true);
  fire('keydown', { key: 'Escape' });
  assert.equal(a.open, false);
  assert.deepEqual(a.closes, ['escape']);
  a.unregister();
});

test('closed dropdowns are not closed again; closeAllDropdowns honours exceptId', () => {
  const a = fakeDropdown('t4-a');
  const b = fakeDropdown('t4-b');
  closeAllDropdowns();
  assert.deepEqual(a.closes, []);
  a.open = true; b.open = true;
  closeAllDropdowns('t4-b');
  assert.equal(a.open, false);
  assert.equal(b.open, true);
  closeDropdown('t4-b');
  assert.deepEqual(b.closes, ['api']);
  a.unregister(); b.unregister();
});

test('unregister removes the dropdown; one shared listener pair only', () => {
  const a = fakeDropdown('t5-a');
  a.unregister();
  a.open = true;
  fire('keydown', { key: 'Escape' });
  assert.equal(a.open, true);
  assert.equal(listeners.click.length, 1);
  assert.equal(listeners.keydown.length, 1);
});

test('registerDropdown validates its options', () => {
  assert.throws(() => registerDropdown({ id: 'x' }), TypeError);
});
