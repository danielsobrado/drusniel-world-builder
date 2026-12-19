import { activeExactVisualCache, exactVisualKey, encodeVisualBytes, decodeVisualBytes } from '../../performance/qa/ExactVisualCache.js';
import { STALE_SIGNATURE } from './wscRebuildCache.js';

export function wscLabConfigIdentity(config) {
  if (!activeExactVisualCache('wsc')) return null;
  try { return exactVisualKey('wsc-config-v1', config); }
  catch { return null; }
}

function slotInput(slot) {
  const { descriptor: d, page, materialBake: bake } = slot;
  return {
    chunk: [d.chunkX, d.chunkZ, d.originCellX, d.originCellZ],
    heights: page.heights, tiles: page.tiles, tilePixels: page.tilePixels,
    masks: page.surfaceMaskPixels,
    forestFloorPixels: slot.forestFloorPixels, forestFloorSize: slot.forestFloorSize,
    material: bake ? { resolution: bake.resolution, channels: bake.channels } : null,
  };
}

export function prepareWscLabBuild(field, job, chunkSize, tileSize) {
  const cache = activeExactVisualCache('wsc');
  if (!cache || !field.labConfigIdentity || job.reuse || !field.worldNoisePixels) return;
  try {
    const key = exactVisualKey('wsc-window-v2', {
      canopy: field.canopy?.palette.bytes ?? null, soil: field.soilGround ?? null,
      config: field.labConfigIdentity, resolution: field.resolution, span: field.span,
      center: [job.centerX, job.centerZ], chunkSize, tileSize, baseHeight: job.baseHeight,
      noise: field.worldNoisePixels,
      slots: [...job.slotsByChunk].sort(([a], [b]) => a.localeCompare(b)).map(([id, slot]) => [id, slotInput(slot)]),
    });
    job.labKey = key;
    const record = cache.get(key);
    if (record === null) return;
    try {
      const arrays = JSON.parse(record);
      const count = field.resolution ** 2;
      const heights = decodeVisualBytes(arrays.heights, Float64Array, count);
      const geo = decodeVisualBytes(arrays.geo, Uint16Array, count * 4);
      const base = decodeVisualBytes(arrays.base, Uint8Array, count * 4);
      const eco = decodeVisualBytes(arrays.eco, Uint8Array, count * 4);
      if (!heights.every(Number.isFinite)) throw new Error('Incomplete WSC window.');
      if (field.canopy) field.canopy.build.set(decodeVisualBytes(arrays.canopy, Uint8Array, count * 4));
      field.texelHeights.set(heights);
      field.buildGeo.set(geo);
      field.buildBase.set(base);
      field.buildEco.set(eco);
      job.row = field.resolution;
      job.reused = count;
      job.labHit = true;
    } catch { cache.reject(key); }
  } catch { cache.stats.rejected++; }
}

export function rememberWscLabBuild(field, job) {
  const cache = activeExactVisualCache('wsc');
  if (!cache || !job.labKey || job.labHit ||
      job.noiseVersion !== field.worldNoiseVersion ||
      job.signatures.size !== field.slotsByChunk.size ||
      [...job.signatures.values()].includes(STALE_SIGNATURE) ||
      !field.texelHeights.every(Number.isFinite)) return;
  try {
    cache.put(job.labKey, JSON.stringify({
      ...(field.canopy ? { canopy: encodeVisualBytes(field.canopy.build) } : {}),
      heights: encodeVisualBytes(field.texelHeights),
      geo: encodeVisualBytes(field.buildGeo),
      base: encodeVisualBytes(field.buildBase),
      eco: encodeVisualBytes(field.buildEco),
    }));
  } catch { cache.stats.rejected++; }
}
