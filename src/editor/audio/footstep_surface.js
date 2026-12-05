/**
 * What a footfall lands on, for its sound. A biome names its ground in the
 * `footsteps` column of config/biome-looks.yaml; snow comes from the same
 * accumulation the terrain draws, beach sand from height just above the sea.
 */

/**
 * Every ground a foot can land on, and the one-shot step it falls back to
 * (`player.footstep.<surface>`) while its walk and run loops
 * (public/audio/footstep-loops/<ground>-walk|run.mp3) are still loading.
 */
export const FOOTSTEP_GROUNDS = Object.freeze({
  grass: 'grass',
  'dry-grass': 'grass',
  sand: 'sand',
  gravel: 'gravel',
  leaves: 'leaves',
  'damp-litter': 'leaves',
  needles: 'leaves',
  snow: 'snow',
  ice: 'snow',
  mud: 'mud',
  water: 'water',
});

export const FOOTSTEP_SURFACES = Object.freeze(['water', 'snow', 'mud', 'sand', 'gravel', 'leaves', 'grass']);

/** The editor's road and bare Stone tiles (tileCatalog): paths, not biomes. */
const PAVED_TILES = new Set([13, 15]);
const BEACH_TOP = 1.8;

/**
 * @param {object} footfall
 * @param {boolean} footfall.inWater wading
 * @param {number} footfall.tileId terrain tile under the foot
 * @param {number} footfall.heightAboveSea metres
 * @param {number} footfall.snow 0..1 snow cover
 * @param {Readonly<Record<number, string>>} [footfall.groundByTile] the biome rows' `footsteps`
 * @returns {string} a key of FOOTSTEP_GROUNDS
 */
export function classifyFootstepGround({ inWater, tileId, heightAboveSea, snow, groundByTile = {} }) {
  const ground = groundByTile[tileId];
  if (inWater) return 'water';
  if (snow >= 0.5) return ground === 'ice' ? 'ice' : 'snow';
  if (ground !== 'mud' && heightAboveSea >= 0 && heightAboveSea < BEACH_TOP) return 'sand';
  if (PAVED_TILES.has(tileId)) return 'gravel';
  return ground ?? 'grass';
}

/** The one-shot surface (one of FOOTSTEP_SURFACES) for a footfall. */
export function classifyFootstepSurface(footfall) {
  return FOOTSTEP_GROUNDS[classifyFootstepGround(footfall)];
}
