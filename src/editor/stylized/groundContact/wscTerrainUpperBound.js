/** Per-page vertex maximum, computed once per height buffer. */
const pageMaxima = new WeakMap();

function pageMax(heights) {
  let max = pageMaxima.get(heights);
  if (max !== undefined) return max;
  max = -Infinity;
  for (let i = 0; i < heights.length; i++) if (heights[i] > max) max = heights[i];
  pageMaxima.set(heights, max);
  return max;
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
export function createTerrainUpperBound(terrainView) {
  const store = terrainView?.worldStore;
  const chunkSize = store?.chunkSize ?? 64;
  const tileSize = store?.tileSize ?? 2;
  const chunkWorldSize = chunkSize * tileSize;
  const slots = new Map();
  let max = -Infinity;
  let revision = 0;
  for (const slot of terrainView?.slots ?? []) {
    const d = slot.descriptor;
    if (!d || !slot.page?.heights || slot.loading) continue;
    slots.set(`${d.chunkX}:${d.chunkZ}`, slot);
    max = Math.max(max, pageMax(slot.page.heights));
    // Order-independent mix of every resident page and its revision.
    let h = Math.imul((d.chunkX | 0) ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul((d.chunkZ | 0) + 0x632be5ab, 0xc2b2ae35);
    h = Math.imul(h ^ ((slot.pageRevision ?? 0) | 0), 0x27d4eb2f);
    revision = (revision + (h >>> 0)) % 4294967296;
  }

  const vertexSize = chunkSize + 1;
  function upper(x, z, radius) {
    const minChunkX = Math.floor((x - radius) / chunkWorldSize), maxChunkX = Math.floor((x + radius) / chunkWorldSize);
    const minChunkZ = Math.floor(-(z + radius) / chunkWorldSize), maxChunkZ = Math.floor(-(z - radius) / chunkWorldSize);
    let bound = -Infinity;
    for (let cz = minChunkZ; cz <= maxChunkZ; cz++) {
      for (let cx = minChunkX; cx <= maxChunkX; cx++) {
        const slot = slots.get(`${cx}:${cz}`);
        if (!slot) return Number.NaN;
        const heights = slot.page.heights;
        const chunkTop = pageMax(heights);
        if (chunkTop <= bound) continue;
        const d = slot.descriptor;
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

  return { upper, max, revision: `${slots.size}:${revision}` };
}
