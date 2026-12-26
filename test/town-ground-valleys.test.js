import assert from 'node:assert/strict';
import test from 'node:test';
import { learnValleys } from '../src/editor/water/GeneratorValleys.js';
import { resolveWaterDomainConfig } from '../src/editor/water/WaterConfig.js';
import { WaterTerrainModel } from '../src/editor/water/WaterTerrainModel.js';

const config = resolveWaterDomainConfig({ cellSizeMeters: 10 });
const source = {
  atlas: { width: 500, height: 100 },
  bounds: { minCellX: 0, minCellZ: 0, widthCells: 500, heightCells: 100 },
  rivers: [{ id: 3, widthAtlas: 2, points: [[0, 50], [500, 50]] }],
};
/** A river that starts low runs into a ridge 300 m high: it cuts a gorge through it. */
const ridge = (x) => 20 + 300 * Math.exp(-(((x - 250) / 60) ** 2));

test('towns are planned on the ground that the rivers leave, not on the ridge they cut through', () => {
  const generator = { source, seaLevel: 0, lakeBodies: null, sampleGroundHeight: ridge };
  learnValleys(generator, config);
  const model = new WaterTerrainModel({ source, seed: 1, seaLevel: 0, config, sampleBaseHeight: ridge, sampleBaseTile: () => 4 });
  let cut = 0;
  for (let x = 150; x <= 350; x += 10) {
    for (const z of [54, 60, 70, 90]) {
      const planned = generator.shapeTownGround(x, z, ridge(x));
      assert.ok(Math.abs(planned - model.sampleHeight(x, z)) < 1, `${planned} at ${x}, ${z}; the world has ${model.sampleHeight(x, z)}`);
      cut = Math.max(cut, ridge(x) - planned);
    }
  }
  assert.ok(cut > 100, `the gorge is ${cut} m deep beside the water`);
});

test('a town is told where the rivers run as they are drawn', () => {
  const generator = { source, seaLevel: 0, lakeBodies: null, sampleGroundHeight: ridge };
  learnValleys(generator, config);
  const model = new WaterTerrainModel({ source, seed: 1, seaLevel: 0, config, sampleBaseHeight: ridge, sampleBaseTile: () => 4 });
  let wet = 0;
  for (let x = 100; x <= 400; x += 25) for (let z = 40; z <= 60; z += 0.25) {
    assert.equal(generator.runsRiver(x, z), model.sampleWaterSurface(x, z) !== null, `${x}, ${z}`);
    wet += generator.runsRiver(x, z);
  }
  assert.ok(wet > 0);
});

test('a map without rivers or lakes keeps its ground', () => {
  const generator = { source: {}, seaLevel: 0, lakeBodies: null, sampleGroundHeight: ridge };
  learnValleys(generator, config);
  assert.equal(generator.shapeTownGround(250, 50, 320), 320);
  assert.equal(generator.runsRiver(250, 50), false);
});
