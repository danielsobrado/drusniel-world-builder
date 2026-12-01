import { activeExactVisualCache, exactVisualKey, encodeVisualBytes, decodeVisualBytes } from '../../performance/qa/ExactVisualCache.js';

function attributeIdentity(attribute) {
  if (!attribute) return null;
  return { array: attribute.isInterleavedBufferAttribute ? attribute.data.array : attribute.array,
    stride: attribute.isInterleavedBufferAttribute ? attribute.data.stride : attribute.itemSize,
    offset: attribute.isInterleavedBufferAttribute ? attribute.offset : 0,
    count: attribute.count, itemSize: attribute.itemSize, normalized: attribute.normalized,
    type: attribute.constructor.name };
}

export function cachedCanopyGrid(leaves, resolution, extinction, build) {
  const cache = activeExactVisualCache('canopy');
  if (!cache) return build();
  let key;
  try {
    key = exactVisualKey('canopy-grid-v1', { resolution, extinction, leaves: leaves.map(({ geometry }) => ({
      position: attributeIdentity(geometry.getAttribute('position')), index: attributeIdentity(geometry.index),
      bounds: [geometry.boundingBox.min.toArray(), geometry.boundingBox.max.toArray()],
    })) });
    const record = cache.get(key);
    if (record !== null) {
      try {
        const grid = decodeVisualBytes(record, Float32Array, resolution ** 3);
        if (!grid.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error('Invalid canopy visibility.');
        return grid;
      } catch { cache.reject(key); }
    }
  } catch { cache.stats.rejected++; }
  const grid = build();
  if (key) {
    try { cache.put(key, encodeVisualBytes(grid)); } catch { cache.stats.rejected++; }
  }
  return grid;
}
