import { snowAtPoint, snowBiomeCoverAt } from './SnowAccumulation.js';
import { terrainBakeMacroSeed } from './TerrainBakeNoise.js';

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
 * @param {() => unknown} options.getSeed the world seed, read per call (worlds reload)
 * @param {number} [options.roadTileId] neither gives nor takes biome cover where its biome is unknown
 * @param {(x: number, z: number) => number} [options.getHeight] canonical height, for
 *   the slope a point sheds snow by; without it the point is level
 * @returns {(canonicalX: number, canonicalZ: number, height: number, tileId?: number) => number} 0..1
 */
export function createGroundSnowSampler({ bake, tileSize, getTile, getBiome = null, getSeed, roadTileId = 13, getHeight = null }) {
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
    return snowAtPoint({
      height,
      slope: Math.hypot(dx, dz),
      dx,
      dz,
      curvature: 0,
      tileId: tileId ?? getTile(cellX, cellZ),
      biomeCover: snowBiomeCoverAt(landAt, cellX, cellZ, classification.snowBiomeCover, roadTileId),
      worldX: canonicalX,
      worldZ: canonicalZ,
    }, classification, terrainBakeMacroSeed(bake.macro.seedOffset, getSeed()));
  };
}
