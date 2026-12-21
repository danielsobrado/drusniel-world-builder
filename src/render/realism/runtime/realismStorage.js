// P11 storage keys and verified reads (10-performance, second paragraph): keys hash a
// canonical recipe through the existing derived-data cache (sorted object keys, array
// order kept, NaN rejected). Transient camera and GPU state never enter a stable key.
// A bad entry is evicted alone, retried once from the authoritative input, then falls back.
import { createDerivedCacheKey, sha256Hex } from '../../../cache/DerivedCacheKey.js';

export const REALISM_DOMAIN = 'drusniel.visual-realism';
const TRANSIENT_KEYS = new Set(['camera', 'cameraPosition', 'renderOrigin', 'gpu', 'device', 'frame', 'time', 'exposure']);

/**
 * @param {{ schema: number, algorithmRevision: number, seedDomain: string, product: string,
 *   recipeId?: string, materialIds?: string[], sourceHashes?: string[], config?: object,
 *   geometryDigest?: string, apertureDigest?: string, bakeLighting?: object, weather?: object,
 *   atlasSignature?: string }} recipe
 */
export async function realismStorageKey(recipe) {
  for (const key of Object.keys(recipe)) {
    if (TRANSIENT_KEYS.has(key)) throw new Error(`visual realism storage key: transient input "${key}" cannot key a stable product`);
  }
  return createDerivedCacheKey({ domain: REALISM_DOMAIN, ...recipe });
}

/**
 * Read a stored product, verifying schema and digest.
 * @param {{ read: (id: string) => Promise<{ schema: number, digest: string, bytes: Uint8Array }|null>,
 *   evict: (id: string) => Promise<void>, rebuild: () => Promise<Uint8Array>, write: (id: string, entry: object) => Promise<void>,
 *   log?: (cause: string) => void }} store
 * @returns {Promise<{ bytes: Uint8Array|null, source: 'cache'|'rebuilt'|'fallback', cause?: string }>}
 */
export async function readVerified(key, expectedSchema, store) {
  const entry = await store.read(key.id);
  let cause = null;
  if (!entry) cause = 'missing';
  else if (entry.schema !== expectedSchema) cause = 'unknown schema';
  else if (!entry.bytes || entry.bytes.byteLength === 0) cause = 'short read';
  else if (await sha256Hex(entry.bytes) !== entry.digest) cause = 'bad digest';
  if (!cause) return { bytes: entry.bytes, source: 'cache' };
  if (entry) await store.evict(key.id);
  try {
    const bytes = await store.rebuild();
    const digest = await sha256Hex(bytes);
    await store.write(key.id, { schema: expectedSchema, digest, bytes });
    return { bytes, source: 'rebuilt', cause };
  } catch (error) {
    store.log?.(`${cause}; rebuild failed: ${error.message}`);
    return { bytes: null, source: 'fallback', cause };
  }
}
