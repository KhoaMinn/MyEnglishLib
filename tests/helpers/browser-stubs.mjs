// Giả lập tối thiểu localStorage / window / document trong Node.
// installBrowserStubs(initial) trả về { mem, log }:
//   mem: Map key -> chuỗi (nội dung localStorage)
//   log: danh sách { op: 'set' | 'remove', key, value? } mọi lần ghi/xoá SAU khi cài đặt.
export function installBrowserStubs(initial = {}) {
  const mem = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  const log = [];
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); log.push({ op: 'set', key: k, value: String(v) }); },
    removeItem: (k) => { mem.delete(k); log.push({ op: 'remove', key: k }); },
    clear: () => { mem.clear(); log.push({ op: 'clear' }); }
  };
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.dispatchEvent = () => true;
  globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  const classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  globalThis.document = {
    addEventListener() {},
    visibilityState: 'visible',
    hidden: false,
    documentElement: { classList },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  return { mem, log };
}
