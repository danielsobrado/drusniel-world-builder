import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCanonicalCatchmentField, resolveCatchmentConfig, solveCatchmentGrid } from '../src/editor/world/mountains/CanonicalCatchmentField.js';
import { applyStreamPowerErosion } from '../src/editor/world/mountains/DrainageNetwork.js';

test('priority-flood receivers drain flats and depressions without changing canonical elevations', () => {
  const width = 7, height = 7;
  const elevation = new Float64Array(width * height).fill(50);
  const water = new Uint8Array(elevation.length);
  water[3] = 1;
  elevation[3] = 0;
  elevation[24] = -10;
  const before = elevation.slice();
  const a = solveCatchmentGrid(elevation, water, width, height);
  const b = solveCatchmentGrid(elevation, water, width, height);
  assert.deepEqual(a, b);
  assert.deepEqual(elevation, before);
  let total = 0;
  for (let i = 0; i < elevation.length; i += 1) {
    if (a.receiver[i] < 0) total += a.area[i];
    let cursor = i;
    let steps = 0;
    while (a.receiver[cursor] >= 0) {
      cursor = a.receiver[cursor];
      assert.ok(++steps < elevation.length, 'receiver chain must be acyclic');
    }
  }
  assert.equal(total, elevation.length - 1);
  assert.ok(a.receiver[24] >= 0);
  assert.ok(a.area[3] > 0);
});

test('canonical catchment sampling is bounded, deterministic and independent of regional queries', () => {
  const config = resolveCatchmentConfig({ longEdge: 32, referenceAreaKm2: 25 });
  const args = { minX: -16000, minZ: -8000, maxX: 16000, maxZ: 8000,
    atlasWidth: 64, atlasHeight: 32, config,
    sampleElevation: (x, z) => 200 + Math.abs(x) * 0.02 + (z + 8000) * 0.01,
    isWater: (_x, z) => z < -7400 };
  const a = buildCanonicalCatchmentField(args);
  const b = buildCanonicalCatchmentField(args);
  assert.equal(a.width, 32);
  assert.equal(a.height, 16);
  let peak = 0;
  for (let x = -16000; x <= 16000; x += 500) {
    for (const z of [-7500, -1000, 0, 1000, 7500]) {
      const value = a.sample(x, z);
      assert.equal(value, b.sample(x, z));
      assert.ok(value >= 0 && value <= 1);
      peak = Math.max(peak, value);
    }
  }
  assert.ok(peak > 0);
  assert.equal(a.sample(17000, 0), 0);
  assert.throws(() => resolveCatchmentConfig({ longEdge: 2048 }), /resolution/);
});

test('catchment guidance increases local incision without mutating protected elevations', () => {
  const size = 17;
  const original = Float32Array.from({ length: size * size }, (_, i) =>
    100 + Math.floor(i / size) * 20 + Math.abs(i % size - 8) * 10);
  const normal = original.slice(), guided = original.slice(), disabled = original.slice();
  const pinnedMask = new Uint8Array(original.length);
  pinnedMask[8 * size + 8] = 1;
  const catchmentPrior = new Float32Array(original.length).fill(1);
  const profile = { fluvialErodibility: 0.2, areaExponent: 0.45, slopeExponent: 1 };
  const args = { iterations: 3, pinnedMask };
  applyStreamPowerErosion(normal, size, size, 32, profile, args);
  applyStreamPowerErosion(disabled, size, size, 32, profile, { ...args, catchmentPrior, catchmentIncisionGain: 0 });
  applyStreamPowerErosion(guided, size, size, 32, profile, { ...args, catchmentPrior, catchmentIncisionGain: 0.5 });
  assert.deepEqual(normal, disabled);
  assert.equal(guided[8 * size + 8], original[8 * size + 8]);
  assert.ok(guided.reduce((a, b) => a + b, 0) < normal.reduce((a, b) => a + b, 0));
});
