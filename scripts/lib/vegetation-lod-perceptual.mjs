/**
 * Near-vs-proxy perceptual comparison of vegetation gallery sheets.
 *
 * A sheet is RGBA, one square tile per prototype laid out left to right. Near
 * and proxy tiles of one prototype use the same camera frame, so their masks
 * align pixel for pixel. Background is the sheet's top-left corner colour.
 */

// Antialiased edges blend toward the background; ignore near-background pixels.
const BACKGROUND_TOLERANCE = 6;

// Bands from the 2026-12-04 HEAD gallery (53e473dc). Alpha-cut near cards leave
// gaps a solid proxy fills, so healthy proxies sit at 1.1-1.45x near area; at
// 1.6x a tree proxy already reads as a solid cone over sparse whorls. Winter
// stems are thin, so their IoU floor is lower; a proxy that drops below 0.6x
// of the near stems has visibly lost branches.
export const PERCEPTUAL_BANDS = {
  luma: [0.9, 1.1],
  'clustered-low-poly-canopy': { area: [0.7, 1.5], iou: 0.4 },
  'winter-stems': { area: [0.6, 1.5], iou: 0.3 },
  // A shrub's own largest leaf cards: fewer cards than near, never more cover.
  'leaf-cards': { area: [0.5, 1.2], iou: 0.4 },
  tree: { area: [0.7, 1.5], iou: 0.45 },
};

function tileStats(rgba, width, tileSize, tile, background) {
  const mask = new Uint8Array(tileSize * tileSize);
  let count = 0;
  let lumaSum = 0;
  for (let y = 0; y < tileSize; y++) {
    for (let x = 0; x < tileSize; x++) {
      const offset = (y * width + tile * tileSize + x) * 4;
      const r = rgba[offset], g = rgba[offset + 1], b = rgba[offset + 2];
      if (Math.max(Math.abs(r - background[0]), Math.abs(g - background[1]),
        Math.abs(b - background[2])) <= BACKGROUND_TOLERANCE) continue;
      mask[y * tileSize + x] = 1;
      count++;
      lumaSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    }
  }
  return { mask, count, luma: count ? lumaSum / count : 0 };
}

/** Per-tile luma ratio, area ratio and silhouette IoU (proxy relative to near). */
export function compareGallerySheets(near, proxy, width, height) {
  if (near.length !== proxy.length || near.length !== width * height * 4) {
    throw new Error('Near and proxy sheets must be RGBA of the same size.');
  }
  const tileSize = height;
  const tiles = Math.floor(width / tileSize);
  const nearBg = [near[0], near[1], near[2]];
  const proxyBg = [proxy[0], proxy[1], proxy[2]];
  const result = [];
  for (let tile = 0; tile < tiles; tile++) {
    const n = tileStats(near, width, tileSize, tile, nearBg);
    const p = tileStats(proxy, width, tileSize, tile, proxyBg);
    let intersection = 0;
    for (let i = 0; i < n.mask.length; i++) intersection += n.mask[i] & p.mask[i];
    const union = n.count + p.count - intersection;
    result.push({
      nearPixels: n.count,
      proxyPixels: p.count,
      nearLuma: n.luma,
      proxyLuma: p.luma,
      lumaRatio: n.luma ? p.luma / n.luma : 0,
      areaRatio: n.count ? p.count / n.count : 0,
      iou: union ? intersection / union : 0,
    });
  }
  return result;
}

/** Which bands a comparison breaks for a band kind (a bush proxyKind, or 'tree'). */
export function perceptualFailures(metrics, kind) {
  const band = PERCEPTUAL_BANDS[kind];
  if (!band) throw new Error(`No perceptual band for proxy kind ${kind}.`);
  const [lumaMin, lumaMax] = PERCEPTUAL_BANDS.luma;
  const failures = [];
  if (!(metrics.lumaRatio >= lumaMin && metrics.lumaRatio <= lumaMax)) failures.push('luma');
  if (!(metrics.areaRatio >= band.area[0] && metrics.areaRatio <= band.area[1])) failures.push('area');
  if (!(metrics.iou >= band.iou)) failures.push('iou');
  return failures;
}

/** True when the tree proxy band is collapsed onto the mesh ring (`lod.tree.proxyRadius <= meshRadius`). */
export function treeProxyFallbackOnly(treeLod = {}) {
  return Number.isFinite(treeLod.proxyRadius) && Number.isFinite(treeLod.meshRadius) && treeLod.proxyRadius <= treeLod.meshRadius;
}
