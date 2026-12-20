import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';

import {
  applyWorldScaleConfig,
  resolveWorldScaleConfig,
} from '../src/config/WorldScaleConfig.js';
import {
  azgaarLandHeightMeters,
  convertAzgaarHeight,
  landReliefFraction,
  relaxMacroElevationSlopes,
} from '../src/editor/world/AzgaarElevation.js';
import {
  buildAzgaarImportSummary,
  createAzgaarMacroWorldSource,
} from '../src/editor/import/AzgaarMacroWorldSource.js';
import { AzgaarMacroWorldGenerator } from '../src/editor/world/AzgaarMacroWorldGenerator.js';
import { midbandRidgeHeight, ridgeHeight } from '../src/editor/world/MountainRidges.js';
import { TrailGrading } from '../src/editor/world/TrailGrading.js';

const shippedWorldScale = yaml.load(
  readFileSync(new URL('../config/world-scale.yaml', import.meta.url), 'utf8'),
);
const shippedGuidance = yaml.load(
  readFileSync(new URL('../config/azgaar-guidance.yaml', import.meta.url), 'utf8'),
);

function createContinentalFixture() {
  // 2x2 grid covering a 1,000 px wide map at 10 km/px = 10,000 km source width.
  // Each cell is 500x500 px (area = 250,000 px² -> 5,000 km side in source km).
  return {
    info: { width: 1000, height: 1000, mapName: 'Test Continent', seed: 'scale-test' },
    settings: { distanceScale: 10, distanceUnit: 'km', heightExponent: 2 },
    grid: {
      cellsX: 2,
      cellsY: 2,
      cells: [
        { i: 0, h: 10, temp: 10, prec: 40, t: -1, f: 1 },
        { i: 1, h: 35, temp: 12, prec: 50, t: 1, f: 2 },
        { i: 2, h: 95, temp: -5, prec: 60, t: 2, f: 2 },
        { i: 3, h: 45, temp: 8, prec: 55, t: 1, f: 2 },
      ],
    },
    pack: {
      cells: [
        { i: 0, g: 0, p: [250, 250], area: 250000, h: 10, biome: 0, f: 1, t: -1 },
        { i: 1, g: 1, p: [750, 250], area: 250000, h: 35, biome: 4, f: 2, t: 1 },
        { i: 2, g: 2, p: [250, 750], area: 250000, h: 95, biome: 10, f: 2, t: 2 },
        { i: 3, g: 3, p: [750, 750], area: 250000, h: 45, biome: 6, f: 2, t: 1 },
      ],
      rivers: [
        { i: 1, width: 0.2, points: [[750, 750], [750, 250]] },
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
}

function createImportConfig(withWorldScale = true) {
  const config = {
    map: { tileSize: 2 },
    world: { seaLevel: -1.5 },
    terrain: { minHeight: -16, maxHeight: 48 },
    import: {
      azgaarAtlasLongEdge: 32,
      azgaarOceanTransitionKilometers: 50,
      azgaarGuidance: structuredClone(shippedGuidance),
      azgaarRidges: {
        heightMeters: 280,
        startRelief: 0.3,
        fullRelief: 0.65,
        couloirMeters: 45,
        notchMeters: 40,
      },
    },
  };
  if (withWorldScale) {
    applyWorldScaleConfig(config, structuredClone(shippedWorldScale));
  }
  return config;
}

test('shipped config/world-scale.yaml validates and populates player movement speeds', () => {
  const resolved = resolveWorldScaleConfig(shippedWorldScale);
  assert.equal(resolved.geography.targetCellKm, 2.8);
  assert.equal(resolved.elevation.scale, 0.45);
  assert.equal(resolved.movement.walk, 1.6);
  assert.equal(resolved.movement.run, 5.0);

  const runtime = { player: {} };
  applyWorldScaleConfig(runtime, shippedWorldScale);
  assert.equal(runtime.player.walkSpeed, 1.6);
  assert.equal(runtime.player.runMultiplier, 5.0 / 1.6);
  assert.equal(runtime.player.sprintSpeed, 7.0);

  assert.throws(
    () => resolveWorldScaleConfig({ ...shippedWorldScale, movement: { ...shippedWorldScale.movement, run: 1.0 } }),
    /run must be at least walk/,
  );
});

test('Phase 1 geographic compression derives g from targetCellKm and scales ocean transition', () => {
  const doc = createContinentalFixture();
  const config = createImportConfig(true);
  const summary = buildAzgaarImportSummary(doc, config);

  // Source cell is 5,000 km; targetCellKm is 2.8 km -> g = 2.8 / 5000 = 0.00056 -> width = 5.6 km.
  assert.equal(summary.sourceWidthMeters, 10_000_000);
  assert.ok(Math.abs(summary.physicalWidthMeters - 5600) <= 2);
  assert.ok(Math.abs(summary.cellKilometers - 2.8) < 0.01);

  const source = createAzgaarMacroWorldSource(doc, config);
  assert.equal(source.physical.sourceWidthMeters, 10_000_000);
  assert.ok(Math.abs(source.physical.geographicCompression - 2.8 / 5000) < 1e-6);
  assert.equal(source.terrain.elevationScale, 0.45);
  assert.equal(source.terrain.heightExponent, 2);
  // Ocean transition (50 Azgaar km) scales by g = 0.00056 -> 28 m -> 14 cells.
  assert.equal(source.oceanTransitionCells, 14);
  // Mid-band ridge octave is automatically populated from compressed cell size.
  assert.ok(source.terrain.ridges.macroWavelengthCells >= 512);
  assert.ok(source.terrain.ridges.macroHeightMeters > 0);
});

test('Phase 2 Azgaar elevation curve maps coast to 0 m, peak 100 to ~3024 m, and keeps legacy fallback', () => {
  const terrain = { minHeight: -16, maxHeight: 48, elevationScale: 0.45, heightExponent: 2 };
  assert.equal(azgaarLandHeightMeters(20, 2, 0.45), 0);
  assert.equal(convertAzgaarHeight(20, terrain), 0);
  assert.equal(Math.round(convertAzgaarHeight(100, terrain)), 3024);
  assert.equal(landReliefFraction(20, terrain), 0);
  assert.equal(landReliefFraction(100, terrain), 1);

  // Legacy saved world without elevationScale keeps its old curve.
  const legacy = { minHeight: -16, maxHeight: 48, verticalExaggeration: 48, reliefExponent: 1.5 };
  assert.equal(Math.round(convertAzgaarHeight(100, legacy)), 1958);
});

test('thermal slope relaxation clamps vertical macro cliffs while preserving coastlines', () => {
  const width = 9;
  const height = 9;
  const raw = new Uint8Array(width * height).fill(22);
  // Put sea on row 0 and a sheer 100-raw spire in the middle.
  for (let x = 0; x < width; x += 1) raw[x] = 10;
  raw[4 * width + 4] = 100;

  relaxMacroElevationSlopes(raw, width, height, {
    metersPerAtlasPixel: 250,
    heightExponent: 2,
    elevationScale: 0.45,
    maxMacroSlope: 0.75,
    passes: 8,
  });

  // Coastline stayed sea (<20), spire relaxed downward, neighbors gained talus.
  for (let x = 0; x < width; x += 1) assert.equal(raw[x], 10);
  assert.ok(raw[4 * width + 4] < 100, 'sheer peak relaxed');
  assert.ok(raw[4 * width + 3] > 22, 'neighboring land received relaxed talus');
});

test('mid-band ridges and valley carving operate deterministically on Phase 2 worlds', () => {
  const ridges = {
    heightMeters: 280,
    startRelief: 0.3,
    fullRelief: 0.65,
    macroWavelengthCells: 770,
    macroHeightMeters: 126,
  };
  const midband = midbandRidgeHeight(310, 420, 918273, 0.8, ridges, 1);
  assert.ok(Number.isFinite(midband) && Math.abs(midband) > 0);
  const withMidband = ridgeHeight(310, 420, 918273, 0.8, ridges, 1);
  const withoutMidband = ridgeHeight(310, 420, 918273, 0.8, { ...ridges, macroWavelengthCells: 0 }, 1);
  assert.ok(Math.abs((withMidband - withoutMidband) - midband) < 1e-9);

  const doc = createContinentalFixture();
  const source = createAzgaarMacroWorldSource(doc, createImportConfig(true));
  const generator = new AzgaarMacroWorldGenerator(source, 918273);
  const sample = generator.sampleTerrainHeight(100, 100);
  assert.ok(Number.isFinite(sample));
});

test('TrailGrading cuts deeper mountain pass saddles when passMaxCutMeters is configured', () => {
  const source = {
    physical: { widthMeters: 2000, heightMeters: 2000 },
    bounds: { minCellX: 0, minCellZ: 0, widthCells: 1000, heightCells: 1000 },
    atlas: { width: 100, height: 100 },
    routes: [
      { id: 1, group: 'roads', points: [[0, 50], [100, 50]] },
    ],
  };
  // Steep mountain ridge peaking 70 m above the 500 m approach over a 50 m half-width,
  // centred on an exact 8 m arc sample node (x = 256 -> along = 512 m).
  const ridgeProfile = (x) => {
    const u = (x - 256) / 25;
    return 500 + 70 * Math.exp(-u * u);
  };
  const baseGrading = {
    roadWidthMeters: 6,
    trailWidthMeters: 3,
    maxGrade: 0.14,
    stepMeters: 8,
    arcMeters: 1024,
    maxCutMeters: 10,
    maxFillMeters: 4,
    shoulderMeters: 3,
    bankSlope: 1.4,
    // Spur cuttings would also cut through this short ridge; isolate the pass cut.
    cuttingMaxCutMeters: 0,
  };
  const lowlandOnly = new TrailGrading({ source, sampleTerrainHeight: ridgeProfile, grading: baseGrading });
  const withPassCut = new TrailGrading({
    source,
    sampleTerrainHeight: ridgeProfile,
    grading: { ...baseGrading, passMaxCutMeters: 90, passElevationStartMeters: 250 },
  });

  const crestX = 256;
  const crestZ = 500;
  const rawCrest = ridgeProfile(crestX);
  const gradedLowland = lowlandOnly.grade(crestX, crestZ, rawCrest);
  const gradedPass = withPassCut.grade(crestX, crestZ, rawCrest);

  // Lowland grading is capped at 10 m cut; mountain pass grading cuts a much deeper saddle.
  assert.ok(rawCrest - gradedLowland <= 10.01);
  assert.ok(gradedPass < gradedLowland - 15, `expected pass cut (${gradedPass}) << lowland (${gradedLowland})`);
});
