import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';

import { applyWorldScaleConfig } from '../src/config/WorldScaleConfig.js';
import { createAzgaarMacroWorldSource } from '../src/editor/import/AzgaarMacroWorldSource.js';
import { AzgaarMacroWorldGenerator } from '../src/editor/world/AzgaarMacroWorldGenerator.js';
import { resolveMountainProfiles } from '../src/editor/world/mountains/MountainProfiles.js';
import { RegionalMorphologyField } from '../src/editor/world/mountains/RegionalMorphologyField.js';
import { prepareAzgaarMorphology } from '../src/editor/world/mountains/PrepareAzgaarMorphology.js';
import { createTerrainWorkerBaseTerrain } from '../src/editor/world/TerrainWorkerBaseTerrain.js';
import {
  MORPHOLOGY_GENERATOR_VERSION,
  bakeConstrainedAzgaarRegion,
  computeMorphologyCacheKey,
  hashFloat32Field,
} from '../src/editor/world/mountains/AzgaarConstrainedMorphology.js';

const shippedWorldScale = yaml.load(
  readFileSync(new URL('../config/world-scale.yaml', import.meta.url), 'utf8'),
);
const shippedGuidance = yaml.load(
  readFileSync(new URL('../config/azgaar-guidance.yaml', import.meta.url), 'utf8'),
);
const shippedProfiles = resolveMountainProfiles(
  yaml.load(readFileSync(new URL('../config/mountain-profiles.yaml', import.meta.url), 'utf8')),
);

/**
 * Self-contained Azgaar map fixture with coast, mountain range, downhill river,
 * two named settlements (burgs), and a connecting mountain road.
 */
function createConstrainedAzgaarFixture() {
  const gridCells = [];
  const packCells = [];
  const cellsX = 4;
  const cellsY = 4;
  // Row 0 = ocean (h=10), Row 1 = foothills (h=35..45), Row 2 = mountains (h=82..94), Row 3 = highland valley (h=50..65)
  const heights = [
    [10, 10, 10, 10],
    [35, 38, 42, 36],
    [84, 94, 88, 78],
    [52, 58, 60, 50],
  ];
  const biomes = [
    [0, 0, 0, 0],
    [4, 6, 6, 4],
    [9, 10, 10, 9],
    [6, 4, 4, 6],
  ];
  for (let y = 0; y < cellsY; y += 1) {
    for (let x = 0; x < cellsX; x += 1) {
      const id = y * cellsX + x;
      const h = heights[y][x];
      const b = biomes[y][x];
      const px = (x + 0.5) * 250;
      const py = (y + 0.5) * 250;
      gridCells.push({ i: id, h, temp: h > 80 ? -4 : 10, prec: 55, t: h < 20 ? -1 : 2, f: h < 20 ? 1 : 2 });
      packCells.push({ i: id, g: id, p: [px, py], area: 62500, h, biome: b, f: h < 20 ? 1 : 2, t: h < 20 ? -1 : 2 });
    }
  }
  return {
    info: { width: 1000, height: 1000, mapId: 'acceptance-map-1', mapName: 'Acceptance Map', seed: 'az-accept' },
    settings: { distanceScale: 0.02, distanceUnit: 'km', heightExponent: 2 },
    grid: { cellsX, cellsY, cells: gridCells },
    pack: {
      cells: packCells,
      // River flowing downhill from highland (y=820) through foothills (y=400) toward ocean (y=220).
      rivers: [
        { i: 1, width: 0.12, points: [[620, 820], [560, 620], [520, 420], [500, 220]] },
      ],
      // Road connecting the two settlements across the ridge.
      routes: [
        { i: 1, group: 'roads', points: [[300, 380], [450, 580], [680, 780]] },
      ],
      // Two named settlements on buildable land.
      burgs: [
        {},
        { i: 1, name: 'Foothill Keep', x: 300, y: 380, cell: 5, population: 12 },
        { i: 2, name: 'Highvale', x: 680, y: 780, cell: 14, population: 8 },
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

function createTestSetup() {
  const config = {
    map: { tileSize: 2 },
    world: { seaLevel: -1.5, seed: 918273 },
    terrain: { minHeight: -16, maxHeight: 48 },
    import: {
      azgaarAtlasLongEdge: 64,
      azgaarOceanTransitionKilometers: 1,
      azgaarGuidance: structuredClone(shippedGuidance),
      azgaarTrails: {
        roadWidthMeters: 6,
        trailWidthMeters: 3,
        maxGrade: 0.14,
        stepMeters: 8,
        arcMeters: 1024,
        maxCutMeters: 10,
        maxFillMeters: 4,
        shoulderMeters: 3,
        bankSlope: 1.4,
        passMaxCutMeters: 90,
        passElevationStartMeters: 250,
      },
    },
  };
  applyWorldScaleConfig(config, structuredClone(shippedWorldScale));
  const doc = createConstrainedAzgaarFixture();
  const source = createAzgaarMacroWorldSource(doc, config);
  const metadata = { seed: config.world.seed, version: 1, heightScale: 1, seaLevel: config.world.seaLevel };
  const generator = new AzgaarMacroWorldGenerator(source, metadata);
  return { config, doc, source, generator, metadata };
}

test('Acceptance 1 & 9: deterministic regeneration and cache deletion produce bit-identical terrain', () => {
  const { config, source, generator, metadata } = createTestSetup();
  const bounds = { originX: -6000, originZ: -6000, sizeMeters: 12000, spacingMeters: 128 };

  const bakeA = bakeConstrainedAzgaarRegion({
    generator,
    profileCatalog: shippedProfiles,
    ...bounds,
    worldScale: config.worldScale,
  });

  // Simulate cache deletion and full regeneration from canonical Azgaar source.
  const freshGenerator = new AzgaarMacroWorldGenerator(source, metadata);
  const bakeB = bakeConstrainedAzgaarRegion({
    generator: freshGenerator,
    profileCatalog: shippedProfiles,
    ...bounds,
    worldScale: config.worldScale,
  });

  assert.equal(bakeA.cacheKey, bakeB.cacheKey);
  assert.equal(hashFloat32Field(bakeA.elevation), hashFloat32Field(bakeB.elevation));
  assert.equal(hashFloat32Field(bakeA.slope), hashFloat32Field(bakeB.slope));
  assert.equal(hashFloat32Field(bakeA.drainage), hashFloat32Field(bakeB.drainage));

  // Cache key changes whenever seed, scale, profiles, or generatorVersion change.
  const keySeed = computeMorphologyCacheKey({
    source,
    seed: config.world.seed + 1,
    worldScale: config.worldScale,
    mountainProfiles: shippedProfiles,
    generatorVersion: MORPHOLOGY_GENERATOR_VERSION,
    regionBounds: bounds,
  });
  const keyVersion = computeMorphologyCacheKey({
    source,
    seed: config.world.seed,
    worldScale: config.worldScale,
    mountainProfiles: shippedProfiles,
    generatorVersion: MORPHOLOGY_GENERATOR_VERSION + 1,
    regionBounds: bounds,
  });
  assert.notEqual(bakeA.cacheKey, keySeed);
  assert.notEqual(bakeA.cacheKey, keyVersion);
});

test('Acceptance 2 & 3: random chunk generation order and chunk boundaries have zero drift or seams', () => {
  const { config, generator } = createTestSetup();
  const baked = bakeConstrainedAzgaarRegion({
    generator,
    profileCatalog: shippedProfiles,
    originX: -6000,
    originZ: -6000,
    sizeMeters: 12000,
    spacingMeters: 128,
    worldScale: config.worldScale,
  });
  generator.setRegionalMorphology(new RegionalMorphologyField([baked]));

  const chunkSize = 64;
  const coords = [];
  for (let cz = -2; cz <= 2; cz += 1) {
    for (let cx = -2; cx <= 2; cx += 1) {
      coords.push([cx, cz]);
    }
  }
  const sampleChunk = (cx, cz) => {
    const out = new Float32Array((chunkSize + 1) * (chunkSize + 1));
    let idx = 0;
    for (let z = 0; z <= chunkSize; z += 1) {
      for (let x = 0; x <= chunkSize; x += 1) {
        out[idx++] = generator.sampleTerrainHeight(cx * chunkSize + x, cz * chunkSize + z);
      }
    }
    return out;
  };

  const forward = new Map(coords.map(([cx, cz]) => [`${cx}:${cz}`, sampleChunk(cx, cz)]));
  const reversed = new Map([...coords].reverse().map(([cx, cz]) => [`${cx}:${cz}`, sampleChunk(cx, cz)]));

  for (const [key, buf] of forward.entries()) {
    assert.equal(hashFloat32Field(buf), hashFloat32Field(reversed.get(key)), `chunk ${key} order-independent`);
  }

  // Verify shared boundary seam between chunk (0,0) right edge and chunk (1,0) left edge is 0.
  const leftChunk = forward.get('0:0');
  const rightChunk = forward.get('1:0');
  for (let z = 0; z <= chunkSize; z += 1) {
    const hLeft = leftChunk[z * (chunkSize + 1) + chunkSize];
    const hRight = rightChunk[z * (chunkSize + 1) + 0];
    assert.equal(hLeft, hRight, `zero seam at chunk boundary z=${z}`);
  }
});

test('Acceptance 4, 5, 6 & 7: settlements preserved, rivers drain downhill, roads connected, near/far consistent', () => {
  const { config, source, generator } = createTestSetup();
  const baked = bakeConstrainedAzgaarRegion({
    generator,
    profileCatalog: shippedProfiles,
    originX: -10000,
    originZ: -10000,
    sizeMeters: 20000,
    spacingMeters: 128,
    worldScale: config.worldScale,
  });
  const field = new RegionalMorphologyField([baked]);
  generator.setRegionalMorphology(field);

  // 4. Settlement preservation: 100% of imported burgs retained and buildable pad kept flat.
  assert.equal(source.settlements.length, 2);
  assert.deepEqual(
    source.settlements.map((s) => s.name).sort(),
    ['Foothill Keep', 'Highvale'],
  );
  const metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
  for (const burg of source.settlements) {
    const wx = burg.cellX * metersPerCell;
    const wz = burg.cellZ * metersPerCell;
    const center = field.sample(wx, wz);
    const nearby = field.sample(wx + 64, wz);
    assert.equal(center.valid, true);
    assert.ok(
      Math.abs(center.elevation - nearby.elevation) < 12,
      `settlement ${burg.name} preserves buildable pad (delta=${Math.abs(center.elevation - nearby.elevation).toFixed(2)} m)`,
    );
  }

  // 6. River drainage: no unintended uphill flow along imported river course.
  const river = source.rivers[0];
  const riverPts = river.points.map(([ax, ay]) => [
    (source.bounds.minCellX + (ax / source.atlas.width) * source.bounds.widthCells) * metersPerCell,
    (source.bounds.minCellZ + (ay / source.atlas.height) * source.bounds.heightCells) * metersPerCell,
  ]);
  let prevH = Infinity;
  for (const [wx, wz] of riverPts) {
    const sample = field.sample(wx, wz);
    if (!sample.valid) continue;
    assert.ok(
      sample.elevation <= prevH + 2,
      `river must not climb uphill (${sample.elevation.toFixed(1)} m > ${prevH.toFixed(1)} m)`,
    );
    prevH = sample.elevation;
  }

  // 5. Road connectivity: imported route exists and TrailGrading traces it end-to-end.
  const tg = generator.ensureTrailGrading();
  assert.ok(tg && tg.routes.length === 1);
  assert.ok(tg.routes[0].length > 1000);

  // 7. Near/far terrain consistency: sampleTerrainHeight and sampleMacroColumn share macro silhouette.
  for (const [cx, cz] of [[0, 0], [400, -400], [-600, 600]]) {
    const farH = generator.sampleMacroColumn(cx, cz).height;
    const nearH = generator.sampleTerrainHeight(cx, cz);
    assert.ok(
      Math.abs(nearH - farH) < 35,
      `near (${nearH.toFixed(1)}) and far (${farH.toFixed(1)}) match macro silhouette at (${cx},${cz})`,
    );
  }
});


test('morphology cache covers geometry, climate, settings and canonical key order', () => {
  const { config, source } = createTestSetup();
  const input = {
    source, seed: config.world.seed, worldScale: config.worldScale,
    mountainProfiles: shippedProfiles,
    regionBounds: { originX: 0, originZ: 0, sizeMeters: 1024, spacingMeters: 32 },
  };
  const baseline = computeMorphologyCacheKey(input);
  assert.equal(baseline, computeMorphologyCacheKey({ ...input,
    regionBounds: { spacingMeters: 32, sizeMeters: 1024, originZ: 0, originX: 0 },
  }));
  for (const property of ['rivers', 'routes', 'settlements', 'lakes']) {
    const changed = structuredClone(source);
    changed[property] = [...(changed[property] ?? []), { id: 999, points: [[1, 2], [3, 4]] }];
    assert.notEqual(computeMorphologyCacheKey({ ...input, source: changed }), baseline, property);
  }
  const changedClimate = structuredClone(source);
  changedClimate.atlas.fields.temperature.data += 'A';
  assert.notEqual(computeMorphologyCacheKey({ ...input, source: changedClimate }), baseline);
  assert.notEqual(computeMorphologyCacheKey({ ...input, fluvialIterations: 7 }), baseline);
  assert.notEqual(computeMorphologyCacheKey({ ...input, thermalIterations: 9 }), baseline);
});

test('long crossing river and route segments are included even with endpoints outside the region', () => {
  const { source, metadata } = createTestSetup();
  const midZ = source.atlas.height / 2;
  const crossing = [[0, midZ], [source.atlas.width, midZ]];
  const generator = new AzgaarMacroWorldGenerator({
    ...source,
    rivers: [{ ...source.rivers[0], points: crossing }],
    routes: [{ ...source.routes[0], points: crossing }],
  }, metadata);
  const baked = bakeConstrainedAzgaarRegion({
    generator, profileCatalog: shippedProfiles,
    originX: -512, originZ: -512, sizeMeters: 1024, spacingMeters: 64,
    fluvialIterations: 0, thermalIterations: 0,
  });
  assert.equal(baked.constrainedRiverCount, 1);
  assert.equal(baked.constrainedRouteCount, 1);
});


test('prepared morphology survives JSON reload and reaches the terrain worker', async () => {
  const { source, metadata, config } = createTestSetup();
  const profileCatalog = resolveMountainProfiles({
    ...shippedProfiles,
    regionDefaults: {
      ...shippedProfiles.regionDefaults,
      regionSizeMeters: 2048, sampleSpacingMeters: 128, boundaryOverlapSamples: 2,
    },
  });
  const document = { world: { baseTerrain: source, generator: metadata }, chunks: [], objects: [], voxelStamps: [] };
  const prepared = await prepareAzgaarMorphology(document, {
    profileCatalog, worldScale: config.worldScale, regionIndices: [[0, 0], [-1, 0]],
  });
  assert.equal(source.regionalMorphology, undefined);
  const saved = JSON.parse(JSON.stringify(prepared)).world.baseTerrain;
  assert.equal(saved.regionalMorphology.length, 2);
  const workerSource = createTerrainWorkerBaseTerrain(saved);
  assert.deepEqual(workerSource.regionalMorphology, saved.regionalMorphology);
  const main = new AzgaarMacroWorldGenerator(saved, metadata);
  const worker = new AzgaarMacroWorldGenerator(workerSource, metadata);
  for (const [x, z] of [[-256, 128], [0, 128], [256, 128]]) {
    const a = main.sampleRegionalMorphology(x, z);
    const b = worker.sampleRegionalMorphology(x, z);
    assert.ok(a?.valid && b?.valid);
    assert.deepEqual(a, b);
  }
  assert.notEqual(main.settlementRegistryKey, new AzgaarMacroWorldGenerator(source, metadata).settlementRegistryKey);
  await assert.rejects(prepareAzgaarMorphology({ ...document, objects: [{ id: 1 }] }, {
    profileCatalog, worldScale: config.worldScale, regionIndices: [[0, 0]],
  }), /fresh world/);
});
