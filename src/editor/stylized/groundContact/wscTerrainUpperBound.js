import { sampleHeight } from '../scatterMath.js';

/** Adjacent vertex differences bound both partial derivatives of a bilinear cell. */
const pageBounds = new WeakMap();

function measurePage(heights, revision, size) {
  const cached = pageBounds.get(heights);
  if (cached && revision === cached.revision && cached.size === size) return cached;
  const stride = size + 1;
  let max = -Infinity, dx = 0, dz = 0;
  if (heights.length !== stride * stride) return { max: Number.NaN, gradient: Infinity };
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (!Number.isFinite(h)) return { max: Number.NaN, gradient: Infinity };
    max = Math.max(max, h);
    if (i % stride) dx = Math.max(dx, Math.abs(h - heights[i - 1]));
    if (i >= stride) dz = Math.max(dz, Math.abs(h - heights[i - stride]));
  }
  const bounds = { revision, size, max, gradient: Math.hypot(dx, dz) };
  pageBounds.set(heights, bounds);
  return bounds;
}

function resident(slot) {
  return slot.descriptor && !slot.loading ? slot.page?.heights ?? null : null;
}

function unchanged(previous, slots) {
  if (previous.length !== slots.length) return false;
  for (let i = 0; i < slots.length; i++) {
    const current = slots[i];
    const heights = resident(current);
    const old = previous[i];
    if (!heights && !old) continue;
    if (!old || old.heights !== heights || old.revision !== current.pageRevision) return false;
    const d = current.descriptor;
    if (d.chunkX !== old.chunkX || d.chunkZ !== old.chunkZ ||
        d.originCellX !== old.originCellX || d.originCellZ !== old.originCellZ) return false;
  }
  return true;
}

/**
 * Upper bounds on the resident terrain, canonical metres, for V02's up-sun march.
 *
 * `upper(x, z, radius)` is the highest height vertex of every cell touching the square of that
 * half-size around (x, z): a cell's surface never rises above its corner vertices, so this
 * bounds the terrain there. NaN when any of it is not resident. A chunk whose own maximum
 * cannot raise the bound is skipped. `max` is the highest vertex resident anywhere;
 * `revision` changes whenever a resident page changes, arrives or leaves.
 */
export function createTerrainUpperBound(terrainView, previous = null) {
  const store = terrainView?.worldStore;
  const chunkSize = store?.chunkSize ?? 64;
  const tileSize = store?.tileSize ?? 2;
  const chunkWorldSize = chunkSize * tileSize;
  const current = terrainView?.slots ?? [];
  if (previous && previous.chunkSize === chunkSize && previous.tileSize === tileSize
      && unchanged(previous.pages, current)) return previous;
  const slots = new Map();
  let max = -Infinity;
  const pages = current.map(slot => {
    const heights = resident(slot);
    if (!heights) return null;
    const { chunkX, chunkZ, originCellX, originCellZ } = slot.descriptor;
    const { max: top, gradient } = measurePage(heights, slot.pageRevision, chunkSize);
    const page = { heights, top, slope: gradient / tileSize, chunkX, chunkZ, originCellX, originCellZ, revision: slot.pageRevision };
    slots.set(`${chunkX}:${chunkZ}`, page);
    max = Math.max(max, top);
    return page;
  });
  const revision = (previous?.revision ?? 0) + 1;

  // The ray starts on the floor. A maximum alone cannot certify even a gentle slope.
  function clearStart(origin, rise, radius) {
    const [x, y, z] = origin;
    const slot = slots.get(`${Math.floor(x / chunkWorldSize)}:${Math.floor(-z / chunkWorldSize)}`);
    if (!slot || !(slot.slope < rise)) return false;
    const u = x / tileSize - slot.originCellX, v = -z / tileSize - slot.originCellZ;
    if (Math.min(u, v, chunkSize - u, chunkSize - v) * tileSize <= radius) return false;
    return sampleHeight(slot, u, v, chunkSize) <= y;
  }

  const vertexSize = chunkSize + 1;
  function upper(x, z, radius) {
    const minChunkX = Math.floor((x - radius) / chunkWorldSize), maxChunkX = Math.floor((x + radius) / chunkWorldSize);
    const minChunkZ = Math.floor(-(z + radius) / chunkWorldSize), maxChunkZ = Math.floor(-(z - radius) / chunkWorldSize);
    let bound = -Infinity;
    for (let cz = minChunkZ; cz <= maxChunkZ; cz++) {
      for (let cx = minChunkX; cx <= maxChunkX; cx++) {
        const slot = slots.get(`${cx}:${cz}`);
        if (!slot || !Number.isFinite(slot.top)) return Number.NaN;
        if (slot.top <= bound) continue;
        const { heights } = slot;
        const d = slot;
        const x0 = Math.max(0, Math.floor((x - radius) / tileSize - d.originCellX));
        const x1 = Math.min(chunkSize, Math.ceil((x + radius) / tileSize - d.originCellX));
        const z0 = Math.max(0, Math.floor(-(z + radius) / tileSize - d.originCellZ));
        const z1 = Math.min(chunkSize, Math.ceil(-(z - radius) / tileSize - d.originCellZ));
        for (let vz = z0; vz <= z1; vz++) {
          for (let vx = x0; vx <= x1; vx++) {
            const value = heights[vz * vertexSize + vx];
            if (value > bound) bound = value;
          }
        }
      }
    }
    return bound;
  }

  return { upper, clearStart, max, revision, pages, chunkSize, tileSize };
}
