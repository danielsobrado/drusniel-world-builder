import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMountainRidgeSkeleton, resolveRidgeSkeletonConfig } from '../src/editor/world/mountains/MountainRidgeSkeleton.js';

const config = resolveRidgeSkeletonConfig({
  nodeSpacingMeters: 1000, influenceRadiusMeters: 1500, minProminenceMeters: 25,
  boostMeters: 250, minMountainness: 0.4, maxValleyness: 0.6,
});
const ridge = (x, z) => ({
  land: true, elevation: 100 + 1000 * Math.exp(-((z / 1500) ** 2)),
  mountainness: 0.8, valleyness: Math.abs(z) > 3000 ? 0.9 : 0.1,
});
const build = (minX, maxX, sample = ridge) => buildMountainRidgeSkeleton({
  minX, maxX, minZ: -4000, maxZ: 4000, sample, config,
});

test('ridge extraction links existing mountain crests instead of creating ridges in valleys', () => {
  const field = build(-4000, 4000);
  assert.ok(field.nodeCount > 2 && field.linkCount > 1);
  assert.ok(field.sampleBoost(500, 0) > 150);
  assert.ok(field.sampleBoost(500, 800) < field.sampleBoost(500, 0));
  assert.equal(field.sampleBoost(500, 4000), 0);
  const flat = build(-4000, 4000, () => ({ land: true, elevation: 10, mountainness: 0, valleyness: 0 }));
  assert.equal(flat.nodeCount, 0);
  assert.equal(flat.sampleBoost(0, 0), 0);
});

test('global ridge lattice produces identical overlap samples regardless of bake bounds', () => {
  const a = build(-4000, 2000);
  const b = build(-2000, 4000);
  for (let x = -2000; x <= 2000; x += 137) {
    for (let z = -2000; z <= 2000; z += 173) {
      assert.equal(a.sampleBoost(x, z), b.sampleBoost(x, z));
    }
  }
});

test('ridge links do not cross water or canonical valley barriers', () => {
  const field = build(-4000, 4000, (x, z) => Math.abs(x) < 1000
    ? { ...ridge(x, z), land: false }
    : ridge(x, z));
  assert.equal(field.sampleBoost(0, 0) > 0, true, 'nearby crests still have finite influence');
  const narrow = resolveRidgeSkeletonConfig({ ...config, influenceRadiusMeters: 400 });
  const split = buildMountainRidgeSkeleton({
    minX: -4000, maxX: 4000, minZ: -2000, maxZ: 2000,
    sample: (x, z) => Math.abs(x) < 1000 ? { ...ridge(x, z), valleyness: 1 } : ridge(x, z),
    config: narrow,
  });
  assert.equal(split.sampleBoost(0, 0), 0);
  assert.throws(() => resolveRidgeSkeletonConfig({ influenceRadiusMeters: 100000 }), /spacing, radius/);
});
