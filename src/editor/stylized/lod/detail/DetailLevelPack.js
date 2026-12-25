import { BufferAttribute } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { resolveAssetUrl } from '../../../assets/assetUrl.js';
import { inflateGzipResponse } from '../../../actors/scenePreprocessing.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { DETAIL_LEVEL_DATA, DETAIL_LEVEL_MANIFEST, detailLevelSettings, matchesFingerprint } from './detailLevelBake.js';

const LOAD_TIMEOUT_MS = 10000;

/**
 * The baked simpler versions of the code-made ground plants. A plant the bake does not
 * describe exactly keeps its full geometry at every distance.
 */
export class DetailLevelPack {
  constructor(manifest, buffer) {
    if (manifest?.settings !== detailLevelSettings()) throw new Error('Detail levels were baked with other settings. Run npm run bake:detail-levels.');
    if (manifest.dataBytes !== buffer.byteLength) throw new Error('Detail level data does not match its manifest.');
    this.plants = manifest.plants;
    this.buffer = buffer;
  }

  /** Adds the levels of one prototype definition to its geometries. Returns how many parts got them. */
  apply(definition) {
    let applied = 0;
    for (const [part, { geometry }] of definition.parts.entries()) {
      const baked = this.plants[definition.id]?.[part];
      if (!baked) continue;
      if (!matchesFingerprint(geometry, baked)) {
        PerfCounters.inc('detailLevelMismatches');
        console.warn(`Detail levels of ${definition.id} are stale; it keeps full geometry.`);
        continue;
      }
      if (baked.levels.length === 0) continue;
      this.install(geometry, baked.levels);
      applied++;
    }
    PerfCounters.inc('detailLevelParts', applied);
    return applied;
  }

  /** One index buffer: the full plant, then each level. The draw range stays the full plant. */
  install(geometry, levels) {
    const full = geometry.index.array, vertices = geometry.attributes.position.count;
    const total = levels.reduce((sum, level) => sum + level.count, full.length);
    const indices = new (vertices > 65535 ? Uint32Array : Uint16Array)(total);
    indices.set(full);
    const ranges = [{ start: 0, count: full.length, error: 0 }];
    let start = full.length;
    for (const { offset, bytes, count, error } of levels) {
      const decoded = new Uint32Array(count);
      MeshoptDecoder.decodeIndexSequence(new Uint8Array(decoded.buffer), count, 4, new Uint8Array(this.buffer, offset, bytes));
      indices.set(decoded, start);
      ranges.push({ start, count, error });
      start += count;
    }
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometry.setDrawRange(0, full.length);
    geometry.userData = { ...geometry.userData, detailLevels: Object.freeze(ranges) };
  }
}

/** Null when there is no usable bake: every plant then keeps its full geometry. */
export async function loadDetailLevelPack(baseUrl, fetcher = globalThis.fetch) {
  try {
    const signal = AbortSignal.timeout(LOAD_TIMEOUT_MS);
    const response = await fetcher(resolveAssetUrl(baseUrl, DETAIL_LEVEL_MANIFEST), { cache: 'no-cache', signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = await response.json();
    const data = await fetcher(`${resolveAssetUrl(baseUrl, DETAIL_LEVEL_DATA)}?v=${manifest.dataSha256.slice(0, 16)}`, { signal });
    if (!data.ok) throw new Error(`HTTP ${data.status}`);
    const [buffer] = await Promise.all([inflateGzipResponse(data), MeshoptDecoder.ready]);
    return new DetailLevelPack(manifest, buffer);
  } catch (error) {
    console.warn('Detail levels are unavailable; ground plants keep full geometry.', error);
    return null;
  }
}
