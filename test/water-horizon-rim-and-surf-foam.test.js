import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerrainChunkDescriptor } from '../src/editor/world/TerrainStreamingPlan.js';
import {
  updateWaterResidentRim, waterResidentCenter, waterResidentHalfExtent, waterRimAmount, waterRimFlattenAmount, WATER_RIM_START,
} from '../src/editor/stylized/WaterHorizonRim.js';
import { surfFoamEnvelope, SURF_FOAM_BREAKUP, SWASH_FOAM_BREAKUP } from '../src/editor/water/SeaSurfMath.js';

test('the water rim is level and hazed at the edge of the always-resident square', () => {
  const half = 320;
  assert.equal(waterRimAmount(0, 0, half), 0);
  assert.equal(waterRimAmount(half * WATER_RIM_START, 0, half), 0);
  assert.equal(waterRimAmount(0, -half, half), 1);
  // Chebyshev: the square's corner is no farther out than its side.
  assert.equal(waterRimAmount(half, half, half), waterRimAmount(half, 0, half));
  // The swell levels out before the colour hazes, and is flat wherever the edge can be.
  assert.ok(waterRimFlattenAmount(half * 0.5, half) > waterRimAmount(half * 0.5, 0, half));
  assert.equal(waterRimFlattenAmount(2 * 128, half), 1);
  assert.equal(waterRimFlattenAmount(30, half), 0);
  // The storm crests that domed the horizon, 70–150 m out, are mostly levelled.
  assert.ok(waterRimFlattenAmount(100, half) > 0.5);
  const mid = waterRimAmount(half * 0.8, 10, half);
  assert.ok(mid > 0 && mid < 1);
});

test('the resident rim follows the focus chunk in render space', () => {
  const focusChunk = { chunkX: 3, chunkZ: -2 };
  const origin = { toRender: (x, z) => ({ x: x - 1000, z: z + 500 }) };
  updateWaterResidentRim({ focusChunk, chunkSize: 64, tileSize: 2, loadRadius: 2, floatingOrigin: origin });
  const { centerWorldX, centerWorldZ } = createTerrainChunkDescriptor({ ...focusChunk, chunkSize: 64, tileSize: 2 });
  assert.equal(waterResidentCenter.value.x, centerWorldX - 1000);
  assert.equal(waterResidentCenter.value.y, centerWorldZ + 500);
  assert.equal(waterResidentHalfExtent.value, 2.5 * 128);
});

test('surf foam stays in bands near shore, tears into clumps out, and fades with depth', () => {
  const b = SURF_FOAM_BREAKUP;
  // Close in, all but the weakest noise keeps the foam.
  assert.equal(surfFoamEnvelope(0, 0.5, 0.4), 1);
  // Farther out the same noise value drops it: only the clumps survive.
  assert.equal(surfFoamEnvelope(b.reachMeters, 0.5, 0.4), 0);
  assert.equal(surfFoamEnvelope(b.reachMeters, 0.5, 0.95), 1);
  // Past the bar nothing is left.
  assert.equal(surfFoamEnvelope(2, b.depthFadeEndMeters, 1), 0);
  assert.ok(surfFoamEnvelope(2, (b.depthFadeStartMeters + b.depthFadeEndMeters) / 2, 1) < 1);
});

test('swash foam on the water keeps to the waterline instead of netting the shelf', () => {
  const b = SWASH_FOAM_BREAKUP;
  assert.equal(surfFoamEnvelope(0.5, 0.1, 0.5, b), 1);
  // A metre and more under a shallow shelf, nothing is left of the wash's lace.
  assert.equal(surfFoamEnvelope(0.5, b.depthFadeEndMeters, 1, b), 0);
  assert.equal(surfFoamEnvelope(b.reachMeters, 0.1, 0.5, b), 0);
});
