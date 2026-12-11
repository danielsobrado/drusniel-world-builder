import { encodeTerrainMaterialFarColor } from './TerrainMaterialBakeFarColor.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * The bake's far colour from what a committed page already holds, for a chunk
 * drawn before its bake publishes. Without it the medium and far rings drew the
 * raw Azgaar map colour beside baked neighbours — a red-brown chunk next to a
 * grey-olive one, split along the chunk edge until every bake had landed.
 *
 * Same palette and weights as the bake (encodeTerrainMaterialFarColor and the
 * grass/dirt split of TerrainMaterialBakeCpu) on flat ground: no rock, snow,
 * shoreline or wetness, and a neutral macro tint, which the bake fills in later.
 */
export function encodeProvisionalFarColor({
  page,
  chunkSize,
  resolution,
  style,
  macro = null,
  canopyPixels = null,
  canopySize = 0,
  target = new Uint8Array(resolution * resolution * 4),
}) {
  const { tilePixels, surfaceMaskPixels, heights } = page;
  const scale = macro?.heightShadeScale ?? 0;
  const minShade = macro?.minHeightShade ?? 1;
  const maxShade = macro?.maxHeightShade ?? 1;
  const canopyAlong = resolution > 1 && canopySize > 0 ? (canopySize - 1) / (resolution - 1) : 0;
  for (let z = 0; z < resolution; z += 1) {
    const cellZ = cellAt(z, resolution, chunkSize);
    for (let x = 0; x < resolution; x += 1) {
      const cellX = cellAt(x, resolution, chunkSize);
      const offset = (cellZ * chunkSize + cellX) * 4;
      const path = surfaceMaskPixels[offset] / 255;
      const coverage = surfaceMaskPixels[offset + 1] / 255;
      const land = 1 - surfaceMaskPixels[offset + 2] / 255;
      const grass = coverage * (1 - path) * land;
      const dirt = Math.max(path, 1 - coverage);
      const total = grass + dirt;
      const canopy = canopyPixels && canopySize > 0
        ? canopyPixels[(clamp(Math.round(z * canopyAlong), 0, canopySize - 1) * canopySize
          + clamp(Math.round(x * canopyAlong), 0, canopySize - 1)) * 4] / 255
        : 0;
      const height = heights ? cellHeight(heights, chunkSize, cellX, cellZ) : 0;
      encodeTerrainMaterialFarColor(
        target,
        (z * resolution + x) * 4,
        tilePixels,
        offset,
        style,
        total > 1e-9 ? grass / total : 0,
        total > 1e-9 ? dirt / total : 1,
        0,
        0,
        1,
        1,
        1,
        0,
        0,
        canopy,
        clamp(1 + height * scale, minShade, maxShade),
        path,
      );
    }
  }
  return target;
}

// Edge-aligned like the bake's texels (TerrainMaterialBakeCpu.texelCellPosition), clamped into this page.
function cellAt(index, resolution, chunkSize) {
  const position = resolution > 1 ? index / (resolution - 1) * chunkSize : chunkSize / 2;
  return clamp(Math.floor(position), 0, chunkSize - 1);
}

function cellHeight(heights, size, x, z) {
  const row = size + 1;
  return (heights[z * row + x] + heights[z * row + x + 1]
    + heights[(z + 1) * row + x] + heights[(z + 1) * row + x + 1]) * 0.25;
}
