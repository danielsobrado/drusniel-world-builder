import { createStylizedSceneLoader } from '../../../stylized/StylizedSceneAssetCache.js';
import { loadSettlementAuthoredParts } from './SettlementAuthoredParts.js';

/** Scenes downloading at once: a town asks for a handful, and the nearest go first. */
const AT_ONCE = 2;

/**
 * The downloads behind the settlement pool's authored props: a few scenes
 * loading at a time, off the frame, each finished one handed back for the pool
 * to install on its own frame. The GLTF loader (with its Meshopt and KTX2
 * decoders) is made on first use, so a world without farms or harbours never
 * creates it.
 */
export class SettlementAuthoredLoads {
  constructor({ renderer, baseUrl = '/', load = null }) {
    this.renderer = renderer;
    this.baseUrl = baseUrl;
    this.load = load;
    this.context = null;
    this.loading = 0;
    /** Loaded, not yet installed: `{ entry, parts, family }`. */
    this.loaded = [];
    this.disposed = false;
  }

  get pending() {
    return this.loading + this.loaded.length;
  }

  loader() {
    if (this.load) return this.load;
    this.context ??= createStylizedSceneLoader({ renderer: this.renderer, baseUrl: this.baseUrl });
    return (entry) => loadSettlementAuthoredParts(this.context.loader, this.baseUrl, entry);
  }

  /** Start loading what `take` gives, up to the limit; `live` and `fail` are the pool's. */
  start(take, live, fail) {
    while (!this.disposed && this.loading < AT_ONCE) {
      const entry = take();
      if (!entry) return;
      entry.state = 'loading';
      this.loading += 1;
      this.loader()(entry).then(
        (result) => {
          this.loading -= 1;
          if (this.disposed || !live(entry)) return release(result);
          this.loaded.push({ entry, ...result });
          return undefined;
        },
        (error) => {
          this.loading -= 1;
          if (!this.disposed) fail(entry, error);
        },
      );
    }
  }

  /** The next loaded prop whose entry is still wanted, or null. */
  next(live) {
    while (this.loaded.length) {
      const item = this.loaded.shift();
      if (live(item.entry)) return item;
      release(item);
    }
    return null;
  }

  prune(live) {
    this.loaded = this.loaded.filter((item) => live(item.entry) || release(item));
  }

  dispose() {
    this.disposed = true;
    for (const item of this.loaded) release(item);
    this.loaded = [];
    this.context?.release();
    this.context = null;
  }
}

/** Free a load nobody installed. Returns false, for `filter`. */
function release({ parts }) {
  const materials = new Set(parts.map(({ material }) => material));
  for (const { geometry } of parts) geometry.dispose();
  for (const material of materials) {
    for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) material[slot]?.dispose();
    material.dispose();
  }
  return false;
}
