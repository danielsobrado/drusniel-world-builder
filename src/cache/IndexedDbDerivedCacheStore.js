import {
  CacheQuotaError,
  CacheUnavailableError,
  isQuotaExceededError,
} from './DerivedCacheErrors.js';

const DEFAULT_DATABASE_NAME = 'drusniel-derived-cache';
const LEGACY_STORE_NAME = 'artifacts';
const META_STORE_NAME = 'meta';
const BLOB_STORE_NAME = 'blobs';
const LAST_USED_INDEX = 'lastUsed';
const DATABASE_VERSION = 2;
const DEFAULT_STORAGE_HEADROOM_RATIO = 0.25;
const DEFAULT_TOUCH_INTERVAL_MS = 10_000;
// Shared byte total in the meta store. It has no lastUsed, so the LRU index skips it.
const TOTALS_KEY = '__ddc_totals__';

function createTransaction(db, stores, mode) {
  try {
    return db.transaction(stores, mode, { durability: 'relaxed' });
  } catch {
    return db.transaction(stores, mode);
  }
}

function toStoredBytes(record) {
  if (record instanceof Uint8Array) return record;
  if (record instanceof ArrayBuffer) return new Uint8Array(record);
  if (ArrayBuffer.isView(record)) {
    return new Uint8Array(record.buffer, record.byteOffset, record.byteLength);
  }
  throw new Error('IndexedDbDerivedCacheStore requires binary record bytes.');
}

/**
 * Disposable, byte-budgeted IndexedDB persistent store for derived artefacts.
 * Separates small LRU metadata (`meta`) from binary payloads (`blobs`) so reads
 * never rewrite multi-megabyte blobs and eviction scans never deserialize blobs.
 */
export class IndexedDbDerivedCacheStore {
  constructor({
    indexedDB = globalThis.indexedDB,
    storage = globalThis.navigator?.storage ?? null,
    databaseName = DEFAULT_DATABASE_NAME,
    maxBytes = 256 * 1024 * 1024,
    highWatermark = 0.9,
    lowWatermark = 0.75,
    storageHeadroomRatio = DEFAULT_STORAGE_HEADROOM_RATIO,
    touchIntervalMs = DEFAULT_TOUCH_INTERVAL_MS,
    touchDelayMs = 0,
    indexKeys = true,
  } = {}) {
    this.indexedDB = indexedDB ?? null;
    this.storage = storage;
    this.databaseName = databaseName;
    this.configuredMaxBytes = Math.max(0, Math.floor(maxBytes));
    this.effectiveMaxBytes = this.configuredMaxBytes;
    this.highWatermark = highWatermark;
    this.lowWatermark = lowWatermark;
    this.storageHeadroomRatio = storageHeadroomRatio;
    this.touchIntervalMs = Math.max(0, Math.floor(touchIntervalMs));
    this.touchDelayMs = touchDelayMs;
    this.touches = new Set();
    this.touchTimer = null;
    this.database = null;
    this.opening = null;
    this.disposed = false;
    this.estimatedBytes = 0;
    this.evictedBytes = 0;
    this.evictedCount = 0;
    this.budgetChecked = false;
    this.activeWriteTransactions = new Set();
    /** Keys known to be stored, or null until read. Another tab's later writes read as misses. */
    this.knownKeys = null;
    /** Without the key list every lookup asks the database, and finds what other threads have stored since. */
    this.indexing = indexKeys ? null : Promise.resolve(null);
  }

  /** Reads the key list once. Never rejects: without a list every lookup asks the database. */
  whenIndexed() {
    this.indexing ??= this.readKeys().catch(() => null);
    return this.indexing;
  }

  async readKeys() {
    const added = this.keysDuringIndexing = new Set();
    try {
      const keys = await this.transact([META_STORE_NAME], 'readonly', (tx, done) => {
        const store = tx.objectStore(META_STORE_NAME);
        if (typeof store.getAllKeys !== 'function') return;
        const request = store.getAllKeys();
        request.onsuccess = () => done(request.result);
      });
      if (keys && !this.disposed) this.knownKeys = new Set([...keys, ...added]);
    } finally {
      this.keysDuringIndexing = null;
    }
  }

  /** False only when the key is certainly absent. */
  mayHave(key) {
    return this.knownKeys === null || this.knownKeys.has(key);
  }

  async refreshEffectiveBudget() {
    if (this.budgetChecked || !this.storage?.estimate) return this.effectiveMaxBytes;
    this.budgetChecked = true;
    try {
      const estimate = await this.storage.estimate();
      if (Number.isFinite(estimate?.quota) && estimate.quota > 0) {
        const conservative = Math.floor(estimate.quota * this.storageHeadroomRatio);
        this.effectiveMaxBytes = Math.min(this.configuredMaxBytes, conservative);
      }
    } catch {
      // Best-effort only; keep configured ceiling.
    }
    return this.effectiveMaxBytes;
  }

  open() {
    if (this.disposed || !this.indexedDB) {
      return Promise.reject(new CacheUnavailableError('IndexedDB derived cache is unavailable.'));
    }
    if (this.database) return Promise.resolve(this.database);
    if (this.opening) return this.opening;

    this.opening = new Promise((resolve, reject) => {
      let request;
      try {
        request = this.indexedDB.open(this.databaseName, DATABASE_VERSION);
      } catch (error) {
        reject(new CacheUnavailableError('IndexedDB derived cache open failed.', { cause: error }));
        return;
      }
      let blocked = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        // Disposable v1 store can be dropped cleanly during upgrade.
        if (db.objectStoreNames.contains(LEGACY_STORE_NAME) && typeof db.deleteObjectStore === 'function') {
          db.deleteObjectStore(LEGACY_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(META_STORE_NAME)) {
          const metaStore = db.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
          metaStore.createIndex(LAST_USED_INDEX, 'lastUsed');
        }
        if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) {
          db.createObjectStore(BLOB_STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onblocked = () => {
        blocked = true;
        reject(new CacheUnavailableError('IndexedDB derived cache open was blocked.'));
      };
      request.onerror = () => {
        reject(new CacheUnavailableError('IndexedDB derived cache failed to open.', {
          cause: request.error,
        }));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked || this.disposed) {
          db.close();
          reject(new CacheUnavailableError('IndexedDB derived cache closed during open.'));
          return;
        }
        db.onversionchange = () => {
          db.close();
          if (this.database === db) this.database = null;
        };
        this.database = db;
        resolve(db);
      };
    }).finally(() => {
      this.opening = null;
    });

    return this.opening;
  }

  async transact(stores, mode, operation) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = createTransaction(db, stores, mode);
      } catch (error) {
        reject(new CacheUnavailableError('Failed to start IndexedDB transaction.', { cause: error }));
        return;
      }
      if (mode === 'readwrite') {
        this.activeWriteTransactions.add(tx);
      }
      const finishTx = () => {
        if (mode === 'readwrite') {
          this.activeWriteTransactions.delete(tx);
        }
      };
      let result = null;
      tx.oncomplete = () => {
        finishTx();
        resolve(result);
      };
      tx.onabort = () => {
        finishTx();
        const cause = tx.error;
        if (tx._abortedForQuota || isQuotaExceededError(cause)) {
          reject(new CacheQuotaError('IndexedDB derived cache quota exceeded.', { cause }));
        } else {
          reject(new CacheUnavailableError('IndexedDB derived cache transaction aborted.', { cause }));
        }
      };
      tx.onerror = () => {
        finishTx();
        const cause = tx.error;
        if (tx._abortedForQuota || isQuotaExceededError(cause)) {
          reject(new CacheQuotaError('IndexedDB derived cache quota exceeded.', { cause }));
        } else {
          reject(new CacheUnavailableError('IndexedDB derived cache transaction failed.', { cause }));
        }
      };
      try {
        operation(tx, (value) => {
          result = value;
        });
      } catch (error) {
        finishTx();
        try {
          tx.abort();
        } catch {
          // Ignore abort errors after synchronous failure.
        }
        if (isQuotaExceededError(error)) {
          reject(new CacheQuotaError('IndexedDB derived cache quota exceeded.', { cause: error }));
        } else {
          reject(error);
        }
      }
    });
  }

  async get(key) {
    let orphaned = false;
    const entry = await this.transact([META_STORE_NAME, BLOB_STORE_NAME], 'readonly', (tx, done) => {
      const metaStore = tx.objectStore(META_STORE_NAME);
      const blobStore = tx.objectStore(BLOB_STORE_NAME);
      let meta = null;
      let blob = null;
      let pending = 2;

      const finish = () => {
        pending -= 1;
        if (pending > 0) return;
        if (!meta || !blob?.bytes) {
          if (meta || blob) orphaned = true;
          return;
        }
        done({
          bytes: blob.bytes,
          byteLength: meta.byteLength ?? blob.bytes.byteLength,
          generateMs: meta.generateMs ?? 0,
          hitCount: (meta.hitCount ?? 0) + 1,
          lastUsed: meta.lastUsed ?? 0,
        });
      };

      const metaReq = metaStore.get(key);
      metaReq.onsuccess = () => {
        meta = metaReq.result ?? null;
        finish();
      };
      const blobReq = blobStore.get(key);
      blobReq.onsuccess = () => {
        blob = blobReq.result ?? null;
        finish();
      };
    });

    if (orphaned && !this.disposed) {
      void this.delete(key).catch(() => {});
    }
    if (!entry) return null;

    if (!this.disposed && Date.now() - entry.lastUsed >= this.touchIntervalMs) {
      if (this.touchDelayMs > 0) this.queueTouch(key);
      else void this.touch(key).catch(() => {});
    }

    return {
      bytes: toStoredBytes(entry.bytes),
      byteLength: entry.byteLength,
      generateMs: entry.generateMs,
      hitCount: entry.hitCount,
    };
  }

  /** Delay only advisory LRU metadata. Each transaction reads current records so evictions stay final. */
  queueTouch(key) {
    this.touches.add(key);
    this.touchTimer ??= setTimeout(() => {
      const keys = [...this.touches];
      this.cancelTouches();
      void this.touchMany(keys).catch(() => {});
    }, this.touchDelayMs);
  }

  cancelTouches() {
    if (this.touchTimer !== null) clearTimeout(this.touchTimer);
    this.touchTimer = null;
    this.touches.clear();
  }

  touch(key) {
    return this.touchMany([key]);
  }

  async touchMany(keys) {
    if (this.disposed) return;
    await this.transact([META_STORE_NAME], 'readwrite', (tx) => {
      const metaStore = tx.objectStore(META_STORE_NAME);
      for (const key of keys) {
        const req = metaStore.get(key);
        req.onsuccess = () => {
          const meta = req.result;
          if (!meta) return;
          metaStore.put({ ...meta, lastUsed: Date.now(), hitCount: (meta.hitCount ?? 0) + 1 });
        };
      }
    });
  }

  async put(key, recordBytes, metadata = {}) {
    await this.refreshEffectiveBudget();
    const bytes = toStoredBytes(recordBytes);
    const byteLength = bytes.byteLength;
    if (this.effectiveMaxBytes === 0 || byteLength > this.effectiveMaxBytes) {
      return { stored: false, evictedBytes: 0, evictedCount: 0 };
    }
    const now = Date.now();
    const highLimit = Math.floor(this.effectiveMaxBytes * this.highWatermark);
    const lowLimit = Math.floor(this.effectiveMaxBytes * this.lowWatermark);

    const result = await this.transact([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite', (tx, done) => {
      const metaStore = tx.objectStore(META_STORE_NAME);
      const blobStore = tx.objectStore(BLOB_STORE_NAME);

      // Every tab updates the shared total inside its own readwrite transaction;
      // IndexedDB serializes those, so writes from other tabs are counted too.
      const prevReq = metaStore.get(key);
      const totalsReq = metaStore.get(TOTALS_KEY);
      let pendingReads = 2;
      const onRead = () => {
        pendingReads -= 1;
        if (pendingReads > 0) return;
        const previousSize = prevReq.result?.byteLength ?? 0;
        const sharedTotal = totalsReq.result?.totalBytes;
        metaStore.put({
          key,
          domain: metadata.domain ?? 'unknown',
          byteLength,
          lastUsed: now,
          createdAt: now,
          hitCount: 0,
          generateMs: Number.isFinite(metadata.generateMs) ? metadata.generateMs : 0,
        });
        blobStore.put({ key, bytes });

        // A missing total (new database, or after clear) is rebuilt by the scan.
        const projectedBytes = Number.isFinite(sharedTotal)
          ? Math.max(0, sharedTotal - previousSize + byteLength)
          : null;
        if (projectedBytes !== null && projectedBytes <= highLimit) {
          metaStore.put({ key: TOTALS_KEY, totalBytes: projectedBytes });
          done({ stored: true, evictedBytes: 0, evictedCount: 0, totalBytes: projectedBytes });
          return;
        }

        // Scan only the lightweight metadata index — never deserialize blobs during GC.
        let totalBytes = 0;
        const ordered = [];
        const cursorReq = metaStore.index(LAST_USED_INDEX).openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            const value = cursor.value;
            if (value?.key === TOTALS_KEY) {
              cursor.continue();
              return;
            }
            const size = value?.byteLength ?? 0;
            totalBytes += size;
            if (value?.key !== key) {
              ordered.push({ key: value.key, byteLength: size });
            }
            cursor.continue();
            return;
          }
          let evictedBytes = 0;
          let evictedCount = 0;
          const evictedKeys = [];
          if (totalBytes > highLimit) {
            for (let i = 0; i < ordered.length && totalBytes > lowLimit; i += 1) {
              metaStore.delete(ordered[i].key);
              blobStore.delete(ordered[i].key);
              totalBytes -= ordered[i].byteLength;
              evictedBytes += ordered[i].byteLength;
              evictedCount += 1;
              evictedKeys.push(ordered[i].key);
            }
          }
          if (totalBytes > this.effectiveMaxBytes) {
            tx._abortedForQuota = true;
            console.warn?.('IndexedDB derived cache write aborted for exceeding quota.', {
              key,
              byteLength,
              totalBytes,
              effectiveMaxBytes: this.effectiveMaxBytes,
            });
            try {
              tx.abort();
            } catch {
              // Ignore if already aborted.
            }
            return;
          }
          totalBytes = Math.max(0, totalBytes);
          metaStore.put({ key: TOTALS_KEY, totalBytes });
          done({ stored: true, evictedBytes, evictedCount, evictedKeys, totalBytes });
        };
      };
      prevReq.onsuccess = onRead;
      totalsReq.onsuccess = onRead;
    });

    // Only count the write as used after the IDB transaction commits.
    if (result?.stored) {
      this.estimatedBytes = result.totalBytes;
      this.evictedBytes += result.evictedBytes;
      this.evictedCount += result.evictedCount;
      for (const evicted of result.evictedKeys ?? []) this.knownKeys?.delete(evicted);
      this.knownKeys?.add(key);
      this.keysDuringIndexing?.add(key);
    }
    return {
      stored: Boolean(result?.stored),
      evictedBytes: result?.evictedBytes ?? 0,
      evictedCount: result?.evictedCount ?? 0,
      totalBytes: this.estimatedBytes,
    };
  }

  async delete(key) {
    this.touches.delete(key);
    const totalBytes = await this.transact([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite', (tx, done) => {
      const metaStore = tx.objectStore(META_STORE_NAME);
      const blobStore = tx.objectStore(BLOB_STORE_NAME);
      const req = metaStore.get(key);
      const totalsReq = metaStore.get(TOTALS_KEY);
      let pendingReads = 2;
      const onRead = () => {
        pendingReads -= 1;
        if (pendingReads > 0) return;
        metaStore.delete(key);
        blobStore.delete(key);
        const sharedTotal = totalsReq.result?.totalBytes;
        if (req.result && Number.isFinite(sharedTotal)) {
          const next = Math.max(0, sharedTotal - (req.result.byteLength ?? 0));
          metaStore.put({ key: TOTALS_KEY, totalBytes: next });
          done(next);
        }
      };
      req.onsuccess = onRead;
      totalsReq.onsuccess = onRead;
    });
    this.knownKeys?.delete(key);
    if (Number.isFinite(totalBytes)) this.estimatedBytes = totalBytes;
  }

  async clear() {
    this.cancelTouches();
    for (const tx of this.activeWriteTransactions) {
      try {
        tx.abort();
      } catch {
        // Transaction may already be finishing/finished.
      }
    }
    this.activeWriteTransactions.clear();
    await this.transact([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite', (tx) => {
      tx.objectStore(META_STORE_NAME).clear();
      tx.objectStore(BLOB_STORE_NAME).clear();
    });
    this.estimatedBytes = 0;
    this.knownKeys?.clear();
  }

  getStats() {
    return {
      estimatedBytes: this.estimatedBytes,
      effectiveMaxBytes: this.effectiveMaxBytes,
      evictedBytes: this.evictedBytes,
      evictedCount: this.evictedCount,
    };
  }

  dispose() {
    this.cancelTouches();
    this.disposed = true;
    if (this.database) {
      this.database.close();
      this.database = null;
    }
  }
}
