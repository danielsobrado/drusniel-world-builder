import { DerivedCache } from '../cache/DerivedCache.js';
import { CACHE_DOMAINS } from '../cache/DerivedCacheKey.js';
import { IndexedDbDerivedCacheStore } from '../cache/IndexedDbDerivedCacheStore.js';
import { LabMeshCodec } from './LabMeshCodec.js';

/**
 * Finished lab meshes in the derived data cache, for the threads that make them. They open the database themselves: the
 * cache of the main thread copies what it keeps, which would be megabytes in a frame. All share one byte budget, of
 * which lab meshes may fill `domainBytes`. Trouble with storage is only ever a miss.
 *
 * @param {object} settings
 * @param {string} [settings.databaseName]
 * @param {number} settings.maxBytes of the whole database
 * @param {number} settings.domainBytes of it for lab meshes
 * @param {number} settings.maxRecordBytes of one record before it is packed
 */
export function createLabMeshStore({ databaseName, maxBytes, highWatermark, lowWatermark, domainBytes, maxRecordBytes, compression },
  { indexedDB = globalThis.indexedDB, storage = globalThis.navigator?.storage ?? null } = {}) {
  if (!indexedDB) return null;
  // Without a list of keys: another lane may have stored what this one looks for.
  const persistentStore = new IndexedDbDerivedCacheStore({ indexedDB, storage, databaseName, maxBytes, highWatermark, lowWatermark,
    domainMaxBytes: { [CACHE_DOMAINS.LAB_MESH]: domainBytes }, indexKeys: false });
  const cache = new DerivedCache({ persistentStore, maxRecordBytes, compression });
  return {
    read: (key) => cache.get(key, LabMeshCodec),
    /** @returns {Promise<boolean>} whether they are stored. A mesh over the limit of a record is not: it is built on every visit. */
    write: (key, meshes, generateMs) => cache.put(key, meshes, LabMeshCodec, { generateMs }),
    stats: () => cache.getStats(),
  };
}
