/** Enough of IndexedDB for the derived cache: one transaction at a time, and nothing is taken back when one aborts. */
export function createFakeIndexedDb({ failQuotaOnPut = false } = {}) {
  const stores = new Map();
  let lastDurability = null;
  let lastGetMode = null;
  let blobPuts = 0;

  function ensureStore(dbName, storeName) {
    let dbStores = stores.get(dbName);
    if (!dbStores) {
      dbStores = new Map();
      stores.set(dbName, dbStores);
    }
    let map = dbStores.get(storeName);
    if (!map) {
      map = new Map();
      dbStores.set(storeName, map);
    }
    return map;
  }

  return {
    getLastDurability: () => lastDurability,
    getLastGetMode: () => lastGetMode,
    getBlobPutCount: () => blobPuts,
    getRawStore: (dbName, storeName) => ensureStore(dbName, storeName),
    open(dbName) {
      const request = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: {
            contains: (name) => stores.get(dbName)?.has(name) ?? false,
          },
          createObjectStore: (name) => {
            ensureStore(dbName, name);
            return { createIndex: () => {} };
          },
          deleteObjectStore: (name) => {
            stores.get(dbName)?.delete(name);
          },
          close: () => {},
          transaction: (_storeNames, mode, options) => {
            lastDurability = options?.durability ?? null;
            if (mode === 'readonly') lastGetMode = mode;
            const tx = {
              error: null,
              oncomplete: null,
              onabort: null,
              onerror: null,
              aborted: false,
              abort() {
                this.aborted = true;
                queueMicrotask(() => this.onabort?.());
              },
              objectStore(storeName) {
                const map = ensureStore(dbName, storeName);
                return {
                  get(key) {
                    const req = {};
                    queueMicrotask(() => {
                      req.result = map.get(key);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(value) {
                    if (failQuotaOnPut) {
                      const err = new Error('Quota exceeded');
                      err.name = 'QuotaExceededError';
                      tx.error = err;
                      tx.aborted = true;
                      queueMicrotask(() => tx.onerror?.());
                      return {};
                    }
                    if (storeName === 'blobs') blobPuts += 1;
                    map.set(value.key, value);
                    return {};
                  },
                  delete(key) {
                    map.delete(key);
                    return {};
                  },
                  clear() {
                    map.clear();
                    return {};
                  },
                  getAllKeys() {
                    const req = {};
                    queueMicrotask(() => { req.result = [...map.keys()]; req.onsuccess?.(); });
                    return req;
                  },
                  index(indexName) {
                    return {
                      openCursor() {
                        const req = {};
                        const ordered = [...map.values()].sort(
                          (a, b) => (a[indexName] ?? 0) - (b[indexName] ?? 0),
                        );
                        let cursorIndex = 0;
                        const advance = () => {
                          queueMicrotask(() => {
                            if (cursorIndex < ordered.length) {
                              const current = ordered[cursorIndex];
                              cursorIndex += 1;
                              req.result = {
                                value: current,
                                continue: advance,
                              };
                            } else {
                              req.result = null;
                            }
                            req.onsuccess?.();
                          });
                        };
                        advance();
                        return req;
                      },
                    };
                  },
                };
              },
            };
            // Complete transaction after microtasks drain.
            setTimeout(() => {
              if (!tx.aborted) tx.oncomplete?.();
            }, 0);
            return tx;
          },
        };
        request.result = db;
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}
