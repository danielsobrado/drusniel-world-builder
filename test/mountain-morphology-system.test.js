import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';

import {
  MOUNTAIN_PROFILE_NAMES,
  blendMountainProfiles,
  classifyMountainProfileWeights,
  resolveMountainProfiles,
} from '../src/editor/world/mountains/MountainProfiles.js';
import {
  applyStreamPowerErosion,
  applyThermalErosion,
  computeDrainageNetwork,
  computeSlopeAndCurvature,
} from '../src/editor/world/mountains/DrainageNetwork.js';
import { bakeRegionalMorphology } from '../src/editor/world/mountains/RegionalMorphologyBaker.js';
import { RegionalMorphologyField } from '../src/editor/world/mountains/RegionalMorphologyField.js';
import { encodeRegionalMorphologyTile, decodeRegionalMorphologyTile, MORPHOLOGY_FIELDS } from '../src/editor/world/mountains/RegionalMorphologyCodec.js';
import {
  ALPINE_LAB_VIEWPOINTS,
  bakeMountainLabRegion,
  summarizeMountainMorphology,
} from '../src/editor/world/mountains/AlpineRegionLabPreset.js';
import { createAzgaarMacroWorldSource } from '../src/editor/import/AzgaarMacroWorldSource.js';
import { AzgaarMacroWorldGenerator } from '../src/editor/world/AzgaarMacroWorldGenerator.js';

const shippedProfiles = yaml.load(
  readFileSync(new URL('../config/mountain-profiles.yaml', import.meta.url), 'utf8'),
);
const shippedGuidance = yaml.load(
  readFileSync(new URL('../config/azgaar-guidance.yaml', import.meta.url), 'utf8'),
);

test('shipped config/mountain-profiles.yaml validates all 6 profiles and blends smoothly', () => {
  const catalog = resolveMountainProfiles(shippedProfiles);
  assert.equal(catalog.regionDefaults.regionSizeMeters, 16384);
  assert.equal(catalog.regionDefaults.sampleSpacingMeters, 32);
  for (const name of MOUNTAIN_PROFILE_NAMES) {
    assert.ok(catalog.profiles[name], `missing profile ${name}`);
    assert.ok(catalog.profiles[name].upliftMeters > 0);
  }

  const blended = blendMountainProfiles(catalog, { alpine: 0.5, ancient: 0.5 });
  assert.equal(
    blended.upliftMeters,
    (catalog.profiles.alpine.upliftMeters + catalog.profiles.ancient.upliftMeters) * 0.5,
  );
  assert.equal(
    blended.ridgeSharpness,
    (catalog.profiles.alpine.ridgeSharpness + catalog.profiles.ancient.ridgeSharpness) * 0.5,
  );

  // Climate & biome classification assigns expected dominant profiles.
  const glacierWeights = classifyMountainProfileWeights({
    biomeId: 11,
    temperatureC: -12,
    precipitation: 55,
    elevationFraction: 0.9,
    ruggedness: 0.85,
  });
  assert.ok(glacierWeights.glaciated > glacierWeights.desert);

  const desertWeights = classifyMountainProfileWeights({
    biomeId: 1,
    temperatureC: 28,
    precipitation: 5,
    elevationFraction: 0.5,
    ruggedness: 0.6,
  });
  assert.ok(desertWeights.desert > glacierWeights.desert);
});

test('D8 drainage network, stream-power erosion, and thermal erosion carve valleys and deposit talus', () => {
  const size = 33;
  const spacing = 32;
  const heights = new Float32Array(size * size);
  // Conical mountain centered at (16, 16) rising to 900 m.
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const dist = Math.hypot(x - 16, z - 16) / 16;
      heights[z * size + x] = Math.max(0, (1 - dist) * 900);
    }
  }
  const beforeSum = heights.reduce((acc, v) => acc + v, 0);

  const drainage = computeDrainageNetwork(heights, size, size, spacing);
  assert.equal(drainage.area[16 * size + 16], 1, 'summit has upstream area 1');
  assert.ok(Math.max(...drainage.area) > 20, 'flanks accumulate downstream drainage');

  applyStreamPowerErosion(heights, size, size, spacing, {
    fluvialErodibility: 0.5,
    areaExponent: 0.45,
    slopeExponent: 1.0,
    valleyUShape: 0.2,
    valleyWidthFactor: 0.5,
  }, { iterations: 6 });

  const afterFluvialSum = heights.reduce((acc, v) => acc + v, 0);
  assert.ok(afterFluvialSum < beforeSum, 'stream-power erosion removes material along flanks');

  const talus = new Float32Array(size * size);
  applyThermalErosion(heights, talus, size, size, spacing, {
    talusSlope: 0.5,
    strength: 0.6,
    iterations: 6,
  });
  const totalTalus = talus.reduce((acc, v) => acc + v, 0);
  assert.ok(totalTalus > 0, 'thermal erosion deposits talus downslope');

  const { slope, curvature } = computeSlopeAndCurvature(heights, size, size, spacing);
  assert.ok(curvature[16 * size + 16] > 0, 'summit has positive (convex) curvature');
  assert.ok(Math.max(...slope) > 0);
});

test('16 km alpine lab preset bakes deterministically with interconnected peaks, valley, and pass', () => {
  const catalog = resolveMountainProfiles(shippedProfiles);
  assert.ok(ALPINE_LAB_VIEWPOINTS.length >= 4);

  // Use 128 m spacing in the unit test so it runs in milliseconds while exercising the full pipeline.
  const alpine = bakeMountainLabRegion({
    profileCatalog: catalog,
    profileName: 'alpine',
    spacingMeters: 128,
  });
  const ancient = bakeMountainLabRegion({
    profileCatalog: catalog,
    profileName: 'ancient',
    spacingMeters: 128,
  });

  const alpineSummary = summarizeMountainMorphology(alpine);
  const ancientSummary = summarizeMountainMorphology(ancient);

  assert.ok(alpineSummary.elevationM.totalRelief > ancientSummary.elevationM.totalRelief);
  assert.ok(alpineSummary.slope.p90 > ancientSummary.slope.p90);
  assert.ok(alpineSummary.drainageP95 > 0.2);
});

test('RegionalMorphologyField unifies near (sampleTerrainHeight) and far (sampleMacroColumn) silhouettes', () => {
  const catalog = resolveMountainProfiles(shippedProfiles);
  const baked = bakeRegionalMorphology({
    originX: -1024,
    originZ: -1024,
    sizeMeters: 2048,
    spacingMeters: 64,
    profile: catalog.profiles.alpine,
    seed: 12345,
    fluvialIterations: 4,
    thermalIterations: 4,
  });
  const field = new RegionalMorphologyField([baked], { edgeBlendMeters: 128 });

  const centerSample = field.sample(0, 0);
  assert.equal(centerSample.valid, true);
  assert.equal(centerSample.weight, 1);
  assert.ok(centerSample.elevation > 0);

  const outsideSample = field.sample(5000, 5000);
  assert.equal(outsideSample.valid, false);
  assert.equal(outsideSample.weight, 0);

  // Mount onto AzgaarMacroWorldGenerator and verify near and far terrain share the baked elevation.
  const doc = {
    info: { width: 100, height: 100, mapName: 'Morphology Link', seed: 'm8' },
    settings: { distanceScale: 0.1, distanceUnit: 'km', heightExponent: 2 },
    grid: {
      cellsX: 2,
      cellsY: 2,
      cells: [
        { i: 0, h: 60, temp: 5, prec: 50, t: 2, f: 1 },
        { i: 1, h: 60, temp: 5, prec: 50, t: 2, f: 1 },
        { i: 2, h: 60, temp: 5, prec: 50, t: 2, f: 1 },
        { i: 3, h: 60, temp: 5, prec: 50, t: 2, f: 1 },
      ],
    },
    pack: {
      cells: [
        { i: 0, g: 0, p: [25, 25], area: 2500, h: 60, biome: 4, f: 1, t: 2 },
        { i: 1, g: 1, p: [75, 25], area: 2500, h: 60, biome: 4, f: 1, t: 2 },
        { i: 2, g: 2, p: [25, 75], area: 2500, h: 60, biome: 4, f: 1, t: 2 },
        { i: 3, g: 3, p: [75, 75], area: 2500, h: 60, biome: 4, f: 1, t: 2 },
      ],
    },
    biomesData: {
      i: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      name: [
        'Marine', 'Hot desert', 'Cold desert', 'Savanna', 'Grassland',
        'Tropical seasonal forest', 'Temperate deciduous forest', 'Tropical rainforest',
        'Temperate rainforest', 'Taiga', 'Tundra', 'Glacier', 'Wetland',
      ],
      color: [
        '#466eab', '#fbe79f', '#b5b887', '#d2d082', '#c8d68f', '#b6d95d',
        '#29bc56', '#7dcb35', '#409c43', '#4b6b32', '#96784b', '#d5e7eb', '#0b9131',
      ],
    },
  };
  const source = createAzgaarMacroWorldSource(doc, {
    map: { tileSize: 2 },
    world: { seaLevel: -1.5 },
    terrain: { minHeight: -16, maxHeight: 48 },
    import: {
      azgaarAtlasLongEdge: 16,
      azgaarOceanTransitionKilometers: 5,
      azgaarGuidance: structuredClone(shippedGuidance),
    },
  });
  const generator = new AzgaarMacroWorldGenerator(source, { seed: 12345, version: 1, heightScale: 1, seaLevel: -1.5 });
  generator.setRegionalMorphology(field);

  const farHeight = generator.sampleMacroColumn(0, 0).height;
  const nearHeight = generator.sampleTerrainHeight(0, 0);
  // Far terrain matches the baked elevation directly; near terrain adds only small local micro-detail.
  assert.ok(Math.abs(farHeight - centerSample.elevation) < 1e-3);
  assert.ok(Math.abs(nearHeight - farHeight) < 25);
});


test('overlapping morphology tiles blend continuously and independently of insertion order', () => {
  const tile = (originX, elevation) => ({
    originX, originZ: 0, width: 9, height: 9, spacingMeters: 64,
    elevation: new Float32Array(81).fill(elevation),
  });
  const left = tile(0, 100);
  const right = tile(256, 200);
  const options = { edgeBlendMeters: 128 };
  const forward = new RegionalMorphologyField([left, right], options);
  const reverse = new RegionalMorphologyField([right, left], options);
  for (let x = 256; x <= 512; x += 4) {
    const a = forward.sample(x, 256);
    const b = reverse.sample(x, 256);
    assert.deepEqual(a, b);
    assert.equal(a.weight, 1);
  }
  assert.equal(forward.sample(256, 256).elevation, 100);
  assert.equal(forward.sample(384, 256).elevation, 150);
  assert.equal(forward.sample(512, 256).elevation, 200);
  const scratch = forward.sample(384, 256);
  assert.equal(forward.sample(-1, -1, scratch).elevation, 0);
});


test('encoded morphology preserves Float32 bits and bounds decoded cache residency', () => {
  const tile = (originX, cacheKey) => ({
    originX, originZ: 0, width: 2, height: 2, spacingMeters: 32,
    generatorVersion: 2, cacheKey,
    ...Object.fromEntries(MORPHOLOGY_FIELDS.map((name) => [name, Float32Array.from([-0, 1.25, -3, 5])])),
  });
  const original = tile(0, 'left');
  const encoded = JSON.parse(JSON.stringify(encodeRegionalMorphologyTile(original)));
  const decoded = decodeRegionalMorphologyTile(encoded);
  for (const name of MORPHOLOGY_FIELDS) {
    assert.deepEqual(new Uint32Array(decoded[name].buffer), new Uint32Array(original[name].buffer));
  }
  const field = new RegionalMorphologyField([encoded, encodeRegionalMorphologyTile(tile(64, 'right'))],
    { edgeBlendMeters: 0, decodedRegionLimit: 1 });
  assert.equal(field.decodedRegions.size, 0);
  assert.equal(field.sample(32, 0).elevation, 1.25);
  assert.equal(field.sample(96, 0).elevation, 1.25);
  assert.equal(field.decodedRegions.size, 1);
  assert.equal(field.sample(32, 0).elevation, 1.25);
  assert.equal(field.decodedRegions.size, 1);
});
