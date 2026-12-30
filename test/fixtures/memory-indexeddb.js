/** One object store of IndexedDB in memory: a transaction is written whole once nothing more is asked of it, or not at all. */
export function memoryIndexedDb() {
  const stored = new Map(), faults = { write: false };
  const settle = (request, result) => { request.result = result; request.onsuccess?.(); };

  function transaction() {
    const staged = new Map(), self = { error: null };
    let open = 0;
    const perform = (work) => {
      const request = {};
      open += 1;
      setImmediate(() => {
        settle(request, work());
        open -= 1;
        if (open > 0) return;
        if (faults.write && staged.size > 0) { self.error = new Error('The disk is full.'); self.onabort?.(); return; }
        for (const [key, value] of staged) stored.set(key, value);
        self.oncomplete?.();
      });
      return request;
    };
    self.objectStore = () => ({
      get: (key) => perform(() => structuredClone(staged.get(key) ?? stored.get(key))),
      put: (value, key) => perform(() => { staged.set(key, structuredClone(value)); return key; }),
    });
    return self;
  }

  const database = { transaction, createObjectStore() {}, close() {} };
  return { stored, faults, factory: { open: () => { const request = { result: database }; setImmediate(() => { request.onupgradeneeded?.(); request.onsuccess(); }); return request; } } };
}
