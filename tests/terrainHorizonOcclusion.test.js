import assert from 'node:assert/strict';
import test from 'node:test';
import { MinHeightPyramid, isTargetTerrainOccluded } from '../src/render/visibility/TerrainHorizonOcclusion.js';

const SIZE = 201; // 400 m at 2 m
function field(heightAt) {
  const h = new Float32Array(SIZE * SIZE);
  for (let z = 0; z < SIZE; z += 1) for (let x = 0; x < SIZE; x += 1) h[z * SIZE + x] = heightAt(x * 2, z * 2);
  return new MinHeightPyramid(h, SIZE, SIZE, 0, 0, 2);
}
const box = (minX, maxX, minZ, maxZ, minY, maxY) => ({ minX, maxX, minZ, maxZ, minY, maxY });
// A wall-like ridge along z, x ∈ [190, 210] m.
const ridge = (top) => field((x) => (x >= 190 && x <= 210 ? top : 0));
const camera = box(40, 72, 180, 212, 1.6, 5);
const behind = box(300, 332, 180, 212, 0, 20);

test('a ridge taller than every sight line hides the target', () => {
  assert.equal(isTargetTerrainOccluded(camera, behind, ridge(60)), true);
});

test('a ridge lower than some sight line keeps the target visible', () => {
  // From 5 m up, a 20 m tree top 120 m past a 12 m ridge is visible over it.
  assert.equal(isTargetTerrainOccluded(camera, behind, ridge(12)), false);
});

test('partial visibility of a tall target is visible', () => {
  const tower = box(300, 332, 180, 212, 0, 400);
  assert.equal(isTargetTerrainOccluded(camera, tower, ridge(60)), false);
});

test('an elevated camera range above the ridge sees the target', () => {
  const flying = box(40, 72, 180, 212, 1.6, 200);
  assert.equal(isTargetTerrainOccluded(flying, behind, ridge(60)), false);
});

test('a target beside the ridge, not behind it, is visible', () => {
  const beside = box(80, 112, 300, 332, 0, 20);
  assert.equal(isTargetTerrainOccluded(camera, beside, ridge(60)), false);
});

test('a gap in the ridge keeps targets in its line visible', () => {
  const gap = field((x, z) => (x >= 190 && x <= 210 && !(z >= 190 && z <= 202) ? 60 : 0));
  assert.equal(isTargetTerrainOccluded(camera, behind, gap), false);
});

test('overlapping source and target are never hidden', () => {
  assert.equal(isTargetTerrainOccluded(camera, camera, ridge(60)), false);
});

test('terrain outside the pyramid never occludes', () => {
  const pyramid = ridge(60);
  assert.equal(pyramid.minIn(390, 420, 0, 10), -Infinity);
  // Grid is low ground everywhere it is known; the "ridge" would be past its edge.
  const flat = field(() => 0);
  assert.equal(isTargetTerrainOccluded(camera, box(600, 632, 180, 212, 0, 20), flat), false);
});

test('an exhausted subdivision budget answers visible', () => {
  assert.equal(isTargetTerrainOccluded(camera, behind, ridge(60), { maxTests: 0 }), false);
});

test('brute-force rays never see a target the test calls hidden', () => {
  // Random hills; every reported-hidden pair is cross-checked with dense rays.
  const hill = (x, z) => 30 * Math.max(0, Math.sin(x / 37) * Math.cos(z / 53)) + 8 * Math.sin((x + z) / 11);
  const pyramid = field(hill);
  let hidden = 0;
  for (let tx = 220; tx < 380; tx += 32) {
    for (let tz = 20; tz < 380; tz += 32) {
      const target = box(tx, tx + 32, tz, tz + 32, -10, 25);
      if (!isTargetTerrainOccluded(camera, target, pyramid)) continue;
      hidden += 1;
      for (let i = 0; i < 400; i += 1) {
        const p = [40 + 32 * ((i * 0.618) % 1), 5, 180 + 32 * ((i * 0.414) % 1)];
        const q = [tx + 32 * ((i * 0.732) % 1), 25 - 35 * ((i * 0.271) % 1), tz + 32 * ((i * 0.913) % 1)];
        let blocked = false;
        for (let s = 1; s < 200 && !blocked; s += 1) {
          const t = s / 200;
          const x = p[0] + (q[0] - p[0]) * t;
          const z = p[2] + (q[2] - p[2]) * t;
          blocked = p[1] + (q[1] - p[1]) * t < hill(x, z);
        }
        assert.ok(blocked, `ray ${i} reaches target at ${tx},${tz}`);
      }
    }
  }
  assert.ok(hidden > 0, 'the hills should hide some cells');
});
