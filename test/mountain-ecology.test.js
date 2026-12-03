import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveEnvironmentalFieldConfig } from '../src/editor/world/EnvironmentalFieldConfig.js';
import { buildChunkEnvironmentalField, ENV_CHANNELS, ENV_CHANNEL_COUNT, sampleEnvironmentalPoint } from '../src/editor/world/EnvironmentalField.js';
import { createMountainClimateScratch, mountainEcologyModifiers } from '../src/editor/world/mountains/MountainEcology.js';

const environmentConfig = resolveEnvironmentalFieldConfig();
const config = environmentConfig.climate.mountain;
const base = { valid: true, temperature: 0.2, moisture: 0.4, fertility: 0.8 };
const crest = { morphologyWeight: 1, morphologySlope: 1, morphologyCurvature: 0.8, morphologyDrainage: 0, morphologyTalus: 1 };
const valley = { morphologyWeight: 1, morphologySlope: 0.1, morphologyCurvature: -0.8, morphologyDrainage: 1, morphologyTalus: 0 };

test('mountain ecology uses the correct curvature sign, fades with the terrain and resets reused output', () => {
  const out = {};
  const full = { ...mountainEcologyModifiers({ ...base, ...crest }, config, out) };
  assert.ok(full.soilLoss > 0 && full.geologyGain > 0);
  assert.equal(full.moistureGain, 0);
  const half = mountainEcologyModifiers({ ...base, ...crest, morphologyWeight: 0.5 }, config, out);
  assert.equal(half.soilLoss, full.soilLoss * 0.5);
  const wet = mountainEcologyModifiers({ ...base, ...valley }, config, out);
  assert.ok(wet.moistureGain > 0 && wet.soilLoss === 0);
  assert.deepEqual(mountainEcologyModifiers({ ...base, valid: false, ...crest }, config, out),
    { moistureGain: 0, soilLoss: 0, geologyGain: 0 });
  assert.throws(() => resolveEnvironmentalFieldConfig({ climate: { mountain: { rockSlopeFull: 0.2 } } }), /rockSlopeFull/);
});

function climate(sample) {
  return (_x, _z, out = createMountainClimateScratch()) => Object.assign(out, base, sample);
}

test('prepared mountain signals affect both chunk materials and point ecology without changing tile identity', () => {
  const chunkSize = 4;
  const haloSize = 8;
  const args = { halo: new Uint8Array(haloSize ** 2).fill(4), haloSize, searchRadius: 2,
    chunkSize, originX: 0, originZ: 0, tileSize: 2, worldSeed: 123,
    sampleHeight: () => 100, environmentConfig, tiles: new Uint8Array(chunkSize ** 2).fill(4) };
  const plain = buildChunkEnvironmentalField({ ...args, sampleEnvironmentClimate: climate({}) });
  const noWeight = buildChunkEnvironmentalField({ ...args, sampleEnvironmentClimate: climate({ ...crest, morphologyWeight: 0 }) });
  assert.deepEqual(noWeight.envField, plain.envField);
  const high = buildChunkEnvironmentalField({ ...args, sampleEnvironmentClimate: climate(crest) });
  const low = buildChunkEnvironmentalField({ ...args, sampleEnvironmentClimate: climate(valley) });
  const read = (result, channel) => result.envField[5 * ENV_CHANNEL_COUNT + channel];
  assert.ok(read(high, ENV_CHANNELS.FERTILITY) < read(plain, ENV_CHANNELS.FERTILITY));
  assert.ok(read(high, ENV_CHANNELS.GEOLOGY) > read(plain, ENV_CHANNELS.GEOLOGY));
  assert.ok(read(low, ENV_CHANNELS.MOISTURE) > read(plain, ENV_CHANNELS.MOISTURE));
  assert.ok(args.tiles.every((value) => value === 4));
  const point = { x: 3, z: -3, tileSize: 2, worldSeed: 123,
    tileAt: () => 4, heightAt: () => 100, environmentConfig };
  const baseline = sampleEnvironmentalPoint({ ...point, climateAt: climate({}) });
  const rocky = sampleEnvironmentalPoint({ ...point, climateAt: climate(crest) });
  const wet = sampleEnvironmentalPoint({ ...point, climateAt: climate(valley) });
  assert.ok(rocky.fertility < baseline.fertility && rocky.geology > baseline.geology);
  assert.ok(wet.moisture > baseline.moisture);
});
