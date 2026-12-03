const DATABASE_NAME = 'drusniel-mountain-morphology';
const STORE_NAME = 'tiles';
const ACCESS_INDEX = 'accessed';
const DATABASE_VERSION = 1;

export class IndexedDbMorphologyStore {
  constructor({ indexedDB = globalThis.indexedDB, maxEntries, databaseName = DATABASE_NAME } = {}) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 64) {
      throw new Error('Invalid persistent morphology cache limit.');
    }
    this.indexedDB = indexedDB;
    this.databaseName = databaseName;
    this.maxEntries = maxEntries;
    this.database = null;
    this.opening = null;
    this.disposed = false;
  }

  open() {
    if (this.disposed || !this.indexedDB) return Promise.reject(new Error('IndexedDB morphology cache unavailable.'));
    if (this.database) return Promise.resolve(this.database);
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const request = this.indexedDB.open(this.databaseName, DATABASE_VERSION);
      let blocked = false;
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE_NAME);
        store.createIndex(ACCESS_INDEX, 'accessed');
      };
      request.onblocked = () => {
        blocked = true;
        reject(new Error('IndexedDB morphology cache open blocked.'));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked || this.disposed) {
          db.close();
          reject(new Error('IndexedDB morphology cache closed.'));
          return;
        }
        db.onversionchange = () => {
          db.close();
          if (this.database === db) this.database = null;
        };
        this.database = db;
        resolve(db);
      };
    }).finally(() => { this.opening = null; });
    return this.opening;
  }

  async transact(operation) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let result = null;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('Morphology cache transaction aborted.'));
      tx.onerror = () => reject(tx.error ?? new Error('Morphology cache transaction failed.'));
      try {
        operation(store, (value) => { result = value; });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  get(key) {
    return this.transact((store, done) => {
      const request = store.get(key);
      request.onsuccess = () => {
        const entry = request.result;
        if (!entry) return;
        store.put({ ...entry, accessed: Date.now() }, key);
        done(entry);
      };
    });
  }

  put(key, entry) {
    return this.transact((store) => {
      store.put({ ...entry, accessed: Date.now() }, key);
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - this.maxEntries;
        if (excess <= 0) return;
        const request = store.index(ACCESS_INDEX).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor || excess <= 0) return;
          if (cursor.primaryKey !== key) {
            cursor.delete();
            excess -= 1;
          }
          if (excess > 0) cursor.continue();
        };
      };
    });
  }

  dispose() {
    this.disposed = true;
    this.database?.close();
    this.database = null;
  }
}
