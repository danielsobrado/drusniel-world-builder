import { NEUTRAL_CHARACTER } from '../../../stylized/surfaceCharacter/characterRule.js';

/** A town's centre and a ring round it, in cells, so one on a biome border takes the share it is in. */
const RING = Object.freeze([[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]);

function landTiles(generator, settlement, sampler = 'sampleTile') {
  if (typeof generator?.[sampler] !== 'function') return [];
  return RING.map(([dx, dz]) => generator[sampler](settlement.cellX + dx, settlement.cellZ + dz))
    .filter((tile) => Number.isInteger(tile) && tile !== 0);
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The ground snow of the biomes a town stands in. */
export function townSnow(generator, settlement, snowGroundByTile) {
  const tiles = snowGroundByTile?.length ? landTiles(generator, settlement) : [];
  return tiles.length ? mean(tiles.map((tile) => snowGroundByTile[tile] ?? 0)) : 0;
}

/**
 * What those biomes grow and settle on walls: `[moss, grime, wear]` (biome-looks `building`).
 * Asks for the biome beneath the streets: a large town's own tiles are all street.
 */
export function townBuildingCharacter(generator, settlement, characterByTile) {
  const sampler = typeof generator?.sampleBiome === 'function' ? 'sampleBiome' : 'sampleTile';
  const tiles = characterByTile?.length ? landTiles(generator, settlement, sampler) : [];
  return tiles.length
    ? NEUTRAL_CHARACTER.map((neutral, i) => mean(tiles.map((tile) => characterByTile[tile * 3 + i] ?? neutral)))
    : NEUTRAL_CHARACTER;
}

/**
 * The biome under any place of a settlement, by its plan coordinates: what may grow there is asked at the spot itself,
 * so a town on a border keeps to both sides of it.
 *
 * @returns {(x: number, z: number) => { tileId: ?number, land: ?string }} its terrain id and class of land
 */
export function biomeSampler(generator, settlement, tileSize) {
  const sampler = typeof generator?.sampleBiome === 'function' ? 'sampleBiome' : 'sampleTile';
  return (x, z) => {
    const tileId = generator?.[sampler]?.(Math.floor(settlement.cellX + x / tileSize), Math.floor(settlement.cellZ + z / tileSize)) ?? null;
    return { tileId, land: generator?.tileDefinitionById?.get(tileId)?.terrainClass ?? null };
  };
}
