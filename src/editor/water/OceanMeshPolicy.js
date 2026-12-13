export const OCEAN_MESH_DEFAULTS = Object.freeze({
  enabled: false, shortWaveGeometry: false, shortWaveMaxHeightMeters: 0.5,
  enterMeters: 80, exitMeters: 112, cameraHeightLimitMeters: 30,
  highMaxChunks: 2, ultraMaxChunks: 4, updateHz: 5, maxPromotionsPerStep: 1, morphSeconds: 0.4,
});

const RANGES = Object.freeze({
  shortWaveMaxHeightMeters: [0.05, 0.5], morphSeconds: [0.15, 2],
  enterMeters: [16, 160], exitMeters: [32, 240], cameraHeightLimitMeters: [4, 80],
  highMaxChunks: [0, 4], ultraMaxChunks: [0, 8], updateHz: [1, 10], maxPromotionsPerStep: [1, 2],
});
const INTEGERS = ['highMaxChunks', 'ultraMaxChunks', 'updateHz', 'maxPromotionsPerStep'];

export function resolveOceanMesh(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new TypeError('offshoreFft.mesh must be an object.');
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(OCEAN_MESH_DEFAULTS, key)) throw new RangeError(`offshoreFft.mesh.${key} is unknown.`);
  }
  const settings = { ...OCEAN_MESH_DEFAULTS, ...source };
  for (const key of ['enabled', 'shortWaveGeometry']) {
    if (typeof settings[key] !== 'boolean') throw new TypeError(`offshoreFft.mesh.${key} must be boolean.`);
  }
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max
      || (INTEGERS.includes(key) && !Number.isInteger(settings[key]))) throw new RangeError(`offshoreFft.mesh.${key} is out of range.`);
  }
  if (settings.exitMeters - settings.enterMeters < 8 || settings.highMaxChunks > settings.ultraMaxChunks) {
    throw new RangeError('offshoreFft.mesh requires ordered distance and tier budgets.');
  }
  return Object.freeze(settings);
}

export function oceanMeshCapacity(settings, tier) {
  return settings.enabled ? tier === 'ultra' ? settings.ultraMaxChunks : tier === 'high' ? settings.highMaxChunks : 0 : 0;
}

/** Nearest eligible chunks with distance hysteresis and a hard resident cap. */
export function selectOceanRefinement(candidates, settings, capacity) {
  if (capacity <= 0) return [];
  const bias = (settings.exitMeters - settings.enterMeters) * 0.25;
  return candidates.filter(c => c.eligible && Number.isFinite(c.distance)
    && c.distance <= (c.refined ? settings.exitMeters : settings.enterMeters))
    .sort((a, b) => (a.distance - (a.refined ? bias : 0)) - (b.distance - (b.refined ? bias : 0))
      || a.id - b.id).slice(0, capacity).map(c => c.id);
}

export const OCEAN_GEOMETRY_EDGE_CELLS = 2;
export const OCEAN_CONTACT_MIN_SPACING_METERS = 1;

/** Interior fan diagonals are sqrt(2) times the half-grid interval. */
export function oceanShortGeometrySpacing(fft, tier, segments, worldSize) {
  if (!fft?.enabled || !fft.geometry.enabled || fft.geometry.horizontalChop > 0
    || !fft.mesh.shortWaveGeometry || !oceanMeshCapacity(fft.mesh, tier)
    || !Number.isInteger(segments) || segments < 4 || segments > 128 || !Number.isFinite(worldSize) || worldSize <= 0) return null;
  const spacing = worldSize / segments / Math.SQRT2;
  // Bound the CPU contact oracle's retained mode count until native timing is available.
  return spacing >= OCEAN_CONTACT_MIN_SPACING_METERS ? spacing : null;
}

export function oceanGeometryEdgeWeight(u, v, segments) {
  const edgeCells = Math.min(u, v, 1 - u, 1 - v) * segments;
  const t = Math.max(0, Math.min(1, (edgeCells - 1) / (OCEAN_GEOMETRY_EDGE_CELLS - 1)));
  return t * t * (3 - 2 * t);
}
