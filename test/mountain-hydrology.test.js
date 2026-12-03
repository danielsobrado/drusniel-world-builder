import assert from 'node:assert/strict';
import test from 'node:test';
import { solveCanonicalRiverBeds } from '../src/editor/world/mountains/CanonicalRiverBeds.js';
import { applyStreamPowerErosion, applyThermalErosion } from '../src/editor/world/mountains/DrainageNetwork.js';
import { bakeRegionalMorphology } from '../src/editor/world/mountains/RegionalMorphologyBaker.js';

test('canonical confluence beds are downhill across region and river ordering', () => {
  const rivers = [
    { id: 1, points: [[0, 0], [10, 0], [20, 0], [30, 0]] },
    { id: 2, points: [[10, 10], [10, 0]] },
    { id: 3, points: [[20, 0], [10, 0]] },
  ];
  const heights = new Map([['0:0', 120], ['10:0', 90], ['20:0', 70], ['30:0', 80], ['10:10', 30]]);
  const sample = (x, z) => heights.get(`${x}:${z}`);
  const forward = solveCanonicalRiverBeds(rivers, sample);
  const backward = solveCanonicalRiverBeds([...rivers].reverse(), sample).reverse();
  assert.deepEqual(forward, backward);
  assert.deepEqual(forward.map((river) => river.bedElevations), [[120, 30, 30, 30], [30, 30], [30, 30]]);
  assert.deepEqual(rivers[0].bedElevations, undefined);
});

test('erosion leaves hard pins untouched and thermal transfers conserve material', () => {
  const size = 9;
  const heights = new Float32Array(size * size).fill(100);
  heights[40] = 10;
  heights[39] = 900;
  heights[41] = 800;
  const pins = new Uint8Array(heights.length);
  const rivers = new Uint8Array(heights.length);
  pins[39] = 1;
  rivers[40] = 2;
  const talus = new Float32Array(heights.length);
  const sum = () => heights.reduce((total, value) => total + value, 0);
  const initial = sum();
  applyThermalErosion(heights, talus, size, size, 32, { pinnedMask: pins, riverMask: rivers });
  assert.equal(heights[39], 900);
  assert.equal(heights[40], 10);
  assert.equal(talus[40], 0);
  assert.ok(Math.abs(sum() - initial) < 0.01);
  const noThermal = heights.slice();
  applyThermalErosion(heights, talus, size, size, 32, { strength: 0 });
  assert.deepEqual(heights, noThermal);
  applyStreamPowerErosion(heights, size, size, 32, { valleyUShape: 1 }, { pinnedMask: pins, riverMask: rivers });
  assert.equal(heights[39], 900);
  assert.equal(heights[40], 10);
});

test('overlapping river channels select the lowest canonical bed independently of order', () => {
  const rivers = [
    { points: [[0, 256], [512, 256]], widthMeters: 40, bedElevation: 50 },
    { points: [[256, 0], [256, 512]], widthMeters: 40, bedElevation: 30 },
  ];
  const profile = { ridgeSharpness: 1, upliftMeters: 0, massifWavelengthMeters: 2000,
    primaryRidgeWavelengthMeters: 1000, secondaryRidgeWavelengthMeters: 400, ravineWavelengthMeters: 150,
    foothillStrength: 0 };
  const args = { sizeMeters: 512, spacingMeters: 32, profile, sampleBaseElevation: () => 100,
    fluvialIterations: 0, thermalIterations: 0 };
  const a = bakeRegionalMorphology({ ...args, rivers });
  const b = bakeRegionalMorphology({ ...args, rivers: [...rivers].reverse() });
  assert.deepEqual(a.elevation, b.elevation);
  assert.equal(a.elevation[8 * a.width + 8], 30);
});
