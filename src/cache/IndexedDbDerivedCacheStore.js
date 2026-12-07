import {
  CacheQuotaError,
  CacheUnavailableError,
  isQuotaExceededError,
} from './DerivedCacheErrors.js';

const DEFAULT_DATABASE_NAME = 'drusniel-derived-cache';
const STORE_NAME = 'artifacts';
const LAST_USED_INDEX = 'lastUsed';
const DATABASE_VERSION = 1;
const DEFAULT_STORAGE_HEADROOM_RATIO = 0.25;

function createTransaction(db, mode) {
  try {
    return db.transaction(STORE_NAME, mode, { durability: 'relaxed' });
  } catch {
    return db.transaction(STORE_NAME, mode);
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
 * Uses relaxed durability transactions and watermark-based LRU eviction.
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
  } = {}) {
    this.indexedDB = indexedDB ?? null;
    this.storage = storage;
    this.databaseName = databaseName;
    this.configuredMaxBytes = Math.max(0, Math.floor(maxBytes));
    this.effectiveMaxBytes = this.configuredMaxBytes;
    this.highWatermark = highWatermark;
    this.lowWatermark = lowWatermark;
    this.storageHeadroomRatio = storageHeadroomRatio;
    this.database = null;
    this.opening = null;
    this.disposed = false;
    this.estimatedBytes = 0;
    this.evictedBytes = 0;
    this.evictedCount = 0;
    this.budgetChecked = false;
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
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex(LAST_USED_INDEX, 'lastUsed');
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

  async transact(mode, operation) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = createTransaction(db, mode);
      } catch (error) {
        reject(new CacheUnavailableError('Failed to start IndexedDB transaction.', { cause: error }));
        return;
      }
      const store = tx.objectStore(STORE_NAME);
      let result = null;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => {
        const cause = tx.error;
        if (isQuotaExceededError(cause)) {
          reject(new CacheQuotaError('IndexedDB derived cache quota exceeded.', { cause }));
        } else {
          reject(new CacheUnavailableError('IndexedDB derived cache transaction aborted.', { cause }));
        }
      };
      tx.onerror = () => {
        const cause = tx.error;
        if (isQuotaExceededError(cause)) {
          reject(new CacheQuotaError('IndexedDB derived cache quota exceeded.', { cause }));
        } else {
          reject(new CacheUnavailableError('IndexedDB derived cache transaction failed.', { cause }));
        }
      };
      try {
        operation(store, (value) => {
          result = value;
        });
      } catch (error) {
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
    const entry = await this.transact('readwrite', (store, done) => {
      const request = store.get(key);
      request.onsuccess = () => {
        const record = request.result;
        if (!record) return;
        const updated = {
          ...record,
          lastUsed: Date.now(),
          hitCount: (record.hitCount ?? 0) + 1,
        };
        store.put(updated);
        done(record);
      };
    });
    if (!entry) return null;
    return {
      bytes: toStoredBytes(entry.bytes),
      byteLength: entry.byteLength ?? entry.bytes?.byteLength ?? 0,
      generateMs: entry.generateMs ?? 0,
      hitCount: (entry.hitCount ?? 0) + 1,
    };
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

    return this.transact('readwrite', (store, done) => {
      const entry = {
        key,
        domain: metadata.domain ?? 'unknown',
        bytes,
        byteLength,
        lastUsed: now,
        createdAt: now,
        hitCount: 0,
        generateMs: Number.isFinite(metadata.generateMs) ? metadata.generateMs : 0,
      };
      store.put(entry);

      // Compute current bytes and evict oldest entries if above high watermark.
      let totalBytes = 0;
      const ordered = [];
      const cursorReq = store.index(LAST_USED_INDEX).openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const value = cursor.value;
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
        if (totalBytes > highLimit) {
          for (let i = 0; i < ordered.length && totalBytes > lowLimit; i += 1) {
            store.delete(ordered[i].key);
            totalBytes -= ordered[i].byteLength;
            evictedBytes += ordered[i].byteLength;
            evictedCount += 1;
          }
        }
        this.estimatedBytes = Math.max(0, totalBytes);
        this.evictedBytes += evictedBytes;
        this.evictedCount += evictedCount;
        done({ stored: true, evictedBytes, evictedCount, totalBytes: this.estimatedBytes });
      };
    });
  }

  async delete(key) {
    await this.transact('readwrite', (store) => {
      store.delete(key);
    });
  }

  async clear() {
    await this.transact('readwrite', (store) => {
      store.clear();
    });
    this.estimatedBytes = 0;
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
    this.disposed = true;
    if (this.database) {
      this.database.close();
      this.database = null;
    }
  }
}
