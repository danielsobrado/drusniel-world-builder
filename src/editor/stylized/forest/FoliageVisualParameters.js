export const SHARED_LIGHT_KEYS = Object.freeze(['transmission', 'sharedFill', 'airReach']);

export const SURFACE_KEYS = Object.freeze([
  'crownFill', 'crownBounce', 'crownSkyFloor', 'crownBounceFloor', 'crownCoreTint',
  'understoryFill', 'understoryBounce', 'understoryNormalMap', 'understorySkyward',
  'surfaceOcclusion', 'surfaceNormalBlend', 'surfaceWrap', 'surfaceRim', 'surfaceTransmission',
]);

export const FOLIAGE_VISUAL_KEYS = Object.freeze([...SHARED_LIGHT_KEYS, ...SURFACE_KEYS]);
const MAX_MULTIPLIER = 2;

export function normalizeFoliageVisualOverride(values = null) {
  if (values === null) return null;
  if (typeof values !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(values))) {
    throw new Error('Invalid foliage visual override.');
  }
  const result = Object.fromEntries(FOLIAGE_VISUAL_KEYS.map(key => [key, 1]));
  for (const [key, value] of Object.entries(values)) {
    if (!Object.hasOwn(result, key) || !Number.isFinite(value) || value < 0 || value > MAX_MULTIPLIER) {
      throw new Error('Invalid foliage visual multiplier: ' + key);
    }
    result[key] = value;
  }
  return Object.freeze(result);
}
