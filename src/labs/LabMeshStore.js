import { DerivedCache } from '../cache/DerivedCache.js';
import { IndexedDbDerivedCacheStore } from '../cache/IndexedDbDerivedCacheStore.js';
import { LabMeshCodec } from './LabMeshCodec.js';

const DATABASE = 'drusniel-lab-meshes';

/**
 * Finished lab meshes, for the threads that make them. They open the database themselves: the cache of the main thread
 * copies what it keeps, which would be megabytes in a frame. It is a database of its own, because a write locks all of
 * one: beside the terrain's, every mesh waited for the pages being stored. Trouble with storage is only ever a miss.
 *
 * @param {object} settings
 * @param {string} [settings.databaseName]
 * @param {number} settings.maxBytes of all meshes
 * @param {number} settings.maxRecordBytes of one record before it is packed
 */
export function createLabMeshStore({ databaseName = DATABASE, maxBytes, highWatermark, lowWatermark, maxRecordBytes, compression },
  { indexedDB = globalThis.indexedDB, storage = globalThis.navigator?.storage ?? null, touchDelayMs = 0 } = {}) {
  if (!indexedDB) return null;
  // Without a list of keys: another lane may have stored what this one looks for.
  const persistentStore = new IndexedDbDerivedCacheStore({ indexedDB, storage, databaseName, maxBytes, highWatermark, lowWatermark, indexKeys: false, touchDelayMs });
  const cache = new DerivedCache({ persistentStore, maxRecordBytes, compression });
  return {
    read: (key) => cache.get(key, LabMeshCodec),
    /** @returns {Promise<boolean>} whether they are stored. A mesh over the limit of a record is not: it is built on every visit. */
    write: (key, meshes, generateMs) => cache.put(key, meshes, LabMeshCodec, { generateMs }),
    stats: () => cache.getStats(),
  };
}
