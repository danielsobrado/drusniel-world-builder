import { validateVegetationGraphMode } from '../../src/editor/performance/qa/VegetationGraphExperiment.js';
import { normalizeFoliageVisualOverride } from '../../src/editor/stylized/forest/FoliageVisualParameters.js';
import { splitFoliageCalibration } from '../../src/editor/stylized/forest/foliageCalibrationParameters.js';

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const RESERVED = new Set(['baseline', 'restored']);
const validNumber = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export function validateVariant(variant, existing = new Set()) {
  if (!variant || typeof variant.id !== 'string' || !ID.test(variant.id) || variant.id.endsWith('-diff') || (RESERVED.has(variant.id) || variant.id.startsWith('baseline-repeat-')) || existing.has(variant.id)) {
    throw new Error('Invalid, duplicate or reserved variant ID.');
  }
  const params = variant.parameters;
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('Variant parameters must be an object.');
  // Multipliers and absolute calibration keys (foliageCalibrationParameters.js).
  normalizeFoliageVisualOverride(splitFoliageCalibration(params).rest);
  const graphMode = validateVegetationGraphMode(variant.graphMode);
  return { id: variant.id, parameters: { ...params }, ...(variant.graphMode === undefined ? {} : {graphMode}) };
}

export function validateSweep(config) {
  if (!config || config.schemaVersion !== 1 || !Array.isArray(config.variants)) throw new Error('Invalid sweep schema.');
  const { viewport, lighting, framesPerVariant, timeoutMs, maxVariants } = config;
  if (!viewport || !['width', 'height'].every(key => Number.isInteger(viewport[key]) && validNumber(viewport[key], 320, 3840))) throw new Error('Invalid viewport.');
  if (!lighting || (lighting.preset !== null && typeof lighting.preset !== 'string') || !validNumber(lighting.hour, 0, 24) || lighting.weather !== 'off') throw new Error('Warm sweeps require fixed dry lighting.');
  if (!Number.isInteger(framesPerVariant) || !validNumber(framesPerVariant, 1, 120) || !Number.isInteger(timeoutMs) || !validNumber(timeoutMs, 1000, 120000)) throw new Error('Invalid frame budget.');
  if (!Number.isInteger(maxVariants) || !validNumber(maxVariants, 1, 100) || config.variants.length > maxVariants) throw new Error('Invalid variant budget.');
  const baselineRepeats = config.baselineRepeats ?? 3;
  if (!Number.isInteger(baselineRepeats) || !validNumber(baselineRepeats, 3, 10)) throw new Error('Invalid baseline repeat count.');
  const animationSeconds = config.animationSeconds ?? 0;
  if (!validNumber(animationSeconds, 0, 86400)) throw new Error('Invalid animation time.');
  const candidateCache = config.candidateCache ?? { maxEntries: 256, maxBytes: 33554432 };
  if ((candidateCache.reuseShaderRevisions !== undefined && typeof candidateCache.reuseShaderRevisions !== 'boolean') ||
      !Number.isInteger(candidateCache.maxEntries) || !validNumber(candidateCache.maxEntries, 1, 625) ||
      !Number.isInteger(candidateCache.maxBytes) || !validNumber(candidateCache.maxBytes, 1024, 67108864)) {
    throw new Error('Invalid candidate cache budget.');
  }
  const terrainBakeCache = config.terrainBakeCache ?? { maxEntries: 128, maxBytes: 67108864 };
  if (!Number.isInteger(terrainBakeCache.maxEntries) || !validNumber(terrainBakeCache.maxEntries, 1, 625) ||
      !Number.isInteger(terrainBakeCache.maxBytes) || !validNumber(terrainBakeCache.maxBytes, 1024, 134217728)) {
    throw new Error('Invalid terrain bake cache budget.');
  }
  const placementCache = config.placementCache ?? { maxEntries: 128, maxBytes: 67108864 };
  if (!Number.isInteger(placementCache.maxEntries) || !validNumber(placementCache.maxEntries, 1, 625) ||
      !Number.isInteger(placementCache.maxBytes) || !validNumber(placementCache.maxBytes, 1024, 134217728)) {
    throw new Error('Invalid placement cache budget.');
  }
  const surfaceCache = config.surfaceCache ?? {
    canopy: { maxEntries: 32, maxBytes: 33554432 },
    wsc: { maxEntries: 8, maxBytes: 67108864 },
  };
  for (const kind of ['canopy', 'wsc']) {
    const budget = surfaceCache[kind];
    if (!budget || !Number.isInteger(budget.maxEntries) || !validNumber(budget.maxEntries, 1, 128) ||
        !Number.isInteger(budget.maxBytes) || !validNumber(budget.maxBytes, 1024, 134217728)) {
      throw new Error('Invalid surface cache budget: ' + kind);
    }
  }
  const captureMode = config.captureMode ?? 'compositor';
  if (!['compositor', 'render-frame'].includes(captureMode)) throw new Error('Invalid vegetation capture mode.');
  const ids = new Set();
  const variants = config.variants.map(value => {
    const variant = validateVariant(value, ids);
    ids.add(variant.id);
    return variant;
  });
  return { viewport, lighting, framesPerVariant, timeoutMs, maxVariants, animationSeconds, baselineRepeats, candidateCache, terrainBakeCache, placementCache, surfaceCache, captureMode, variants };
}

export function resolveLabPose(manifest, id) {
  if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.poses)) throw new Error('Invalid tree pose manifest.');
  const matches = manifest.poses.filter(pose => pose.id === id);
  if (matches.length !== 1) throw new Error('Pose must resolve uniquely: ' + id);
  const pose = matches[0];
  if (![pose.x, pose.z, pose.yaw, pose.pitch].every(Number.isFinite) || !['player', 'fly'].includes(pose.mode)) throw new Error('Invalid camera pose.');
  if (pose.fov !== undefined && !validNumber(pose.fov, 1, 179)) throw new Error('Invalid camera FOV.');
  if (pose.mode === 'fly' && !validNumber(pose.heightAboveGround, 0, 100000)) throw new Error('Invalid fly height.');
  return pose;
}


/** Reuse the curated WSC world cameras; unresolved discoveries must first be saved. */
export function resolveLabSite(catalog, id) {
  if (catalog?.schemaVersion !== 1 || typeof id !== 'string' || !/^B[0-9]{2}\/C[0-9]{2}$/.test(id)) throw new Error('Invalid biome site ID.');
  const [locationId, cameraId] = id.split('/');
  const location = catalog.locations?.[locationId];
  const camera = location?.cameras?.[cameraId];
  if (!camera || !['procedural', 'astalor'].includes(location.world) || location.findBiome || location.stillmeadow) {
    throw new Error('Site needs a previously resolved fixed world camera: ' + id);
  }
  const pose = { ...camera, id: locationId.toLowerCase() + '-' + cameraId.toLowerCase() };
  resolveLabPose({ schemaVersion: 1, poses: [pose] }, pose.id);
  return { pose, world: location.world, expectedBiome: location.tileId ?? null,
    seed: catalog.worlds?.[location.world]?.seed ?? null, label: location.name };
}
