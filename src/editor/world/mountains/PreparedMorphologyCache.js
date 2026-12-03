import { decodeRegionalMorphologyTile } from './RegionalMorphologyCodec.js';

async function digestTile(tile) {
  const bytes = new TextEncoder().encode(JSON.stringify(tile));
  const result = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Cache entries are derived only. A missing or damaged entry is regenerated. */
export class PreparedMorphologyCache {
  constructor(store, { digest = digestTile, logger = console } = {}) {
    this.store = store;
    this.digest = digest;
    this.logger = logger;
    this.warned = new Set();
  }

  warn(kind, error) {
    if (this.warned.has(kind)) return;
    this.warned.add(kind);
    this.logger.warn(`Mountain morphology cache ${kind}; continuing with generated terrain.`, error);
  }

  async read(key) {
    try {
      const entry = await this.store.get(key);
      if (!entry) return null;
      if (entry.tile?.cacheKey !== key || entry.digest !== await this.digest(entry.tile)) {
        throw new Error('Morphology cache identity or checksum mismatch.');
      }
      decodeRegionalMorphologyTile(entry.tile);
      return entry.tile;
    } catch (error) {
      this.warn('read failed', error);
      return null;
    }
  }

  async write(tile) {
    try {
      await this.store.put(tile.cacheKey, { tile, digest: await this.digest(tile) });
    } catch (error) {
      this.warn('write failed', error);
    }
  }

  dispose() {
    this.store.dispose?.();
  }
}
