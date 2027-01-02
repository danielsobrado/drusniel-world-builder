import { settledSnowCover, snowAccumulation, snowAtPoint, snowBiomeCoverAt } from './SnowAccumulation.js';
import { terrainBakeMacroSeed } from './TerrainBakeNoise.js';

/** The drift noise where snow lies as it mostly does in its country. */
const MEDIAN_DRIFT = 0.5;

/**
 * The snow the terrain draws at one canonical point, for whatever stands on it: a
 * footstep, a town, a tree. One evaluation (snowAtPoint) with the bake's own
 * classification, biome cover and drift seed, so nothing whitens where the ground
 * under it is bare.
 *
 * @param {object} options
 * @param {object} options.bake `stylizedSurface.materialBake`
 * @param {number} options.tileSize metres per cell
 * @param {(cellX: number, cellZ: number) => number} options.getTile terrain tile id
 * @param {(cellX: number, cellZ: number) => number|null|undefined} [options.getBiome] the biome
 *   beneath a road, whose snow the road carries: a town's ground is all road
 * @param {(cellX: number, cellZ: number) => number} [options.getSettled] how far a cell lies in a town's own ground, 0..1
 * @param {() => unknown} options.getSeed the world seed, read per call (worlds reload)
 * @param {number} [options.roadTileId] neither gives nor takes biome cover where its biome is unknown
 * @param {(x: number, z: number) => number} [options.getHeight] canonical height, for
 *   the slope a point sheds snow by; without it the point is level
 * @param {boolean} [options.drifts] false reads the country's snow without its drifts, for what stands over the ground
 *   or spans it: one bare drift beneath must not bare the whole of it
 * @returns {(canonicalX: number, canonicalZ: number, height: number, tileId?: number) => number} 0..1
 */
export function createGroundSnowSampler({ bake, tileSize, getTile, getBiome = null, getSettled = null, getSeed, roadTileId = 13, getHeight = null, drifts = true }) {
  const landAt = (cellX, cellZ) => {
    const tileId = getTile(cellX, cellZ);
    return tileId === roadTileId ? getBiome?.(cellX, cellZ) ?? tileId : tileId;
  };
  const classification = bake.classification;
  return (canonicalX, canonicalZ, height, tileId) => {
    const cellX = Math.floor(canonicalX / tileSize);
    const cellZ = Math.floor(-canonicalZ / tileSize);
    let dx = 0;
    let dz = 0;
    if (getHeight) {
      // The bake's gradient convention: per metre, z along the cell rows (canonical -z).
      const east = getHeight(canonicalX + tileSize, canonicalZ);
      const west = getHeight(canonicalX - tileSize, canonicalZ);
      const south = getHeight(canonicalX, canonicalZ - tileSize);
      const north = getHeight(canonicalX, canonicalZ + tileSize);
      if ([east, west, south, north].every(Number.isFinite)) {
        dx = (east - west) / (2 * tileSize);
        dz = (south - north) / (2 * tileSize);
      }
    }
    const sample = {
      height,
      slope: Math.hypot(dx, dz),
      dx,
      dz,
      curvature: 0,
      tileId: tileId ?? getTile(cellX, cellZ),
      biomeCover: settledSnowCover(
        snowBiomeCoverAt(landAt, cellX, cellZ, classification.snowBiomeCover, roadTileId), getSettled, cellX, cellZ),
      worldX: canonicalX,
      worldZ: canonicalZ,
    };
    if (!drifts) return snowAccumulation({ ...sample, patch: MEDIAN_DRIFT }, classification);
    return snowAtPoint(sample, classification, terrainBakeMacroSeed(bake.macro.seedOffset, getSeed()));
  };
}
