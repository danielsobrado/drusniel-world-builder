const MAX_RADIAL_RESOLUTION = 2048;
const MAX_ANGULAR_RESOLUTION = 4096;
const MAX_VERTEX_COUNT = 1_000_000;

function optionalFinite(value, field, { minimum = null, exclusiveMinimum = false } = {}) {
  if (value === undefined) return;
  if (!Number.isFinite(value)) {
    throw new Error(
      `Invalid editor configuration: world.farTerrain.${field} must be finite.`,
    );
  }
  if (minimum !== null && (exclusiveMinimum ? value <= minimum : value < minimum)) {
    const relation = exclusiveMinimum ? 'greater than' : 'at least';
    throw new Error(
      `Invalid editor configuration: world.farTerrain.${field} must be ${relation} ${minimum}.`,
    );
  }
}

function optionalInteger(value, field, minimum, maximum) {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(
      `Invalid editor configuration: world.farTerrain.${field} must be an integer from ${minimum} to ${maximum}.`,
    );
  }
}

export function validateFarTerrainConfig(farTerrain) {
  if (farTerrain === undefined) return;
  if (!farTerrain || typeof farTerrain !== 'object' || Array.isArray(farTerrain)) {
    throw new Error('Invalid editor configuration: world.farTerrain must be an object.');
  }

  optionalInteger(farTerrain.resolution, 'resolution', 2, MAX_RADIAL_RESOLUTION);
  optionalInteger(
    farTerrain.radialResolution,
    'radialResolution',
    2,
    MAX_RADIAL_RESOLUTION,
  );
  optionalInteger(
    farTerrain.angularResolution,
    'angularResolution',
    8,
    MAX_ANGULAR_RESOLUTION,
  );

  const radialResolution = farTerrain.radialResolution ?? farTerrain.resolution;
  if (radialResolution !== undefined && farTerrain.angularResolution !== undefined
      && radialResolution * farTerrain.angularResolution > MAX_VERTEX_COUNT) {
    throw new Error(
      `Invalid editor configuration: world.farTerrain grid must not exceed ${MAX_VERTEX_COUNT} vertices.`,
    );
  }

  validateVista(farTerrain, radialResolution ?? 160, farTerrain.angularResolution ?? 256);
  optionalFinite(farTerrain.snowLine, 'snowLine');
  if (farTerrain.snowBiomeCover !== undefined) {
    const cover = farTerrain.snowBiomeCover;
    if (!cover || typeof cover !== 'object' || Array.isArray(cover)
        || Object.values(cover).some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error(
        'Invalid editor configuration: world.farTerrain.snowBiomeCover must map tile ids to cover in [0, 1].',
      );
    }
  }
  optionalFinite(farTerrain.rockSlopeStart, 'rockSlopeStart', { minimum: 0 });
  optionalFinite(farTerrain.rockSlopeFull, 'rockSlopeFull', { minimum: 0 });
  optionalFinite(farTerrain.radialFalloff, 'radialFalloff', { minimum: 1 });

  if (farTerrain.rockSlopeStart !== undefined && farTerrain.rockSlopeFull !== undefined
      && farTerrain.rockSlopeFull <= farTerrain.rockSlopeStart) {
    throw new Error(
      'Invalid editor configuration: world.farTerrain.rockSlopeFull must exceed rockSlopeStart.',
    );
  }
}

export const FAR_TERRAIN_CONFIG_LIMITS = Object.freeze({
  maxRadialResolution: MAX_RADIAL_RESOLUTION,
  maxAngularResolution: MAX_ANGULAR_RESOLUTION,
  maxVertexCount: MAX_VERTEX_COUNT,
});

const VISTA_PROFILES = new Set(['dunes', 'plateau', 'hills', 'forest', 'rainforest', 'alpine', 'glacier', 'badlands']);
function validateVista(far, rings, spokes) {
  const v = far.vista;
  if (v === undefined) return;
  const fail = field => { throw new Error(`Invalid editor configuration: world.farTerrain.vista.${field}`); };
  if (typeof v?.enabled !== 'boolean') fail('enabled must be boolean');
  if (!v.enabled) return;
  if (v.horizon !== undefined) validateHorizon(v.horizon, fail);
  for (const key of ['splitMeters', 'materialBlendMeters', 'refineMilliradians', 'fadeStartMeters',
    'fadeEndMeters', 'borderDepthMeters', 'borderBlendMeters', 'rangeSpacingMeters', 'duneSpacingMeters', 'alpineStartMeters']) {
    if (!Number.isFinite(v[key]) || v[key] <= 0) fail(key);
  }
  for (const key of ['duneHeightMeters', 'landmarkHeightMeters', 'cavityStrength', 'valleyHaze']) {
    if (!Number.isFinite(v[key]) || v[key] < 0) fail(key);
  }
  if (v.valleyHaze > 1) fail('valleyHaze');
  if (v.borderDepthMeters <= 2 * v.borderBlendMeters) fail('borderDepthMeters');
  if (v.cavityStrength > 1) fail('cavityStrength');
  if (!Number.isInteger(v.sectors) || v.sectors < 1 || v.sectors > Math.min(64, spokes)) fail('sectors');
  if (!(v.fadeStartMeters < v.fadeEndMeters && v.fadeEndMeters < v.splitMeters)) fail('fadeEndMeters');
  const inner = far.innerRadiusMeters ?? 256;
  const radius = far.radiusMeters ?? 10000;
  const lastShared = inner + (radius - inner) * ((rings - 2) / (rings - 1)) ** (far.radialFalloff ?? 2.2);
  if (v.splitMeters - v.materialBlendMeters <= inner || v.splitMeters > lastShared) fail('splitMeters');
  if (rings * spokes * 2 > MAX_VERTEX_COUNT) fail('grid exceeds maximum with refinement');
  if (!v.profiles || typeof v.profiles !== 'object' || Array.isArray(v.profiles)) fail('profiles');
  for (const [id, profile] of Object.entries(v.profiles)) {
    if (!/^[1-9]\d*$/.test(id) || (+id > 12 && +id < 32) || +id > 254 || !VISTA_PROFILES.has(profile)) fail('profiles');
  }
}

function validateHorizon(h, fail) {
  if (typeof h?.enabled !== 'boolean') fail('horizon.enabled');
  if (!h.enabled) return;
  if (!Array.isArray(h.radii) || h.radii.length < 1 || h.radii.length > 8) fail('horizon.radii');
  if (!Array.isArray(h.haze) || h.haze.length !== h.radii.length) fail('horizon.haze');
  for (let i = 0; i < h.radii.length; i++) {
    if (!Number.isFinite(h.radii[i]) || h.radii[i] <= (h.radii[i - 1] ?? 1)) fail('horizon.radii');
    if (!Number.isFinite(h.haze[i]) || h.haze[i] < (h.haze[i - 1] ?? 0) || h.haze[i] > 1) fail('horizon.haze');
  }
  if (!Number.isInteger(h.columns) || h.columns < 64 || h.columns > 4096) fail('horizon.columns');
  for (const key of ['ceilingMeters', 'valleyMeters', 'bandSlope']) {
    if (!Number.isFinite(h[key]) || h[key] <= 0) fail('horizon.' + key);
  }
  if (h.quality !== undefined && !['original', 'balanced', 'high'].includes(h.quality)) fail('horizon.quality');
  if (h.quality && h.quality !== 'original') {
    for (const [key, limit] of [['valleyDepth', 2], ['clearDensityScale', 1], ['alpenglow', 0.5]]) {
      if (!Number.isFinite(h[key]) || h[key] < 0 || h[key] > limit) fail('horizon.' + key);
    }
    if (h.quality === 'high') {
      if (!Number.isFinite(h.sliceMs) || h.sliceMs <= 0 || h.sliceMs > 5) fail('horizon.sliceMs');
      if (!Number.isInteger(h.highColumns) || h.highColumns < 64 || h.highColumns > 4096) fail('horizon.highColumns');
      for (const key of ['relief', 'cloudShade', 'mist']) {
        if (typeof h[key] !== 'boolean') fail('horizon.' + key);
      }
      for (const [key, limit] of [['transitionMs', 2000], ['radialSearchMeters', 5000]]) {
        if (!Number.isFinite(h[key]) || h[key] < 0 || h[key] > limit) fail('horizon.' + key);
      }
    }
  }
  if (h.bandSlope > 0.3) fail('horizon.bandSlope');
}
