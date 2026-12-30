import test from 'node:test';
import assert from 'node:assert/strict';
import { HorizonProfile } from '../src/editor/world/vista/HorizonProfile.js';

const config = { columns: 64, radii: [1.2, 1.6], ceilingMeters: 2550 };
const view = {
  radius: 1000, worldStore: { tileSize: 1 }, snowBiomeCover: {},
  snowLine: 800, snowFade: 200, vistaConfig: { cavityStrength: 0.3 },
};
function build(sample, sliced = false) {
  const profile = new HorizonProfile(config);
  const job = { originX: 100, originZ: 200,
    relief: { generator: { seaLevel: 10 }, sampleMacroColumn: sample, sample: (x, z, base) => base } };
  let yields = 0;
  while (!profile.advance(job, view, () => sliced)) assert.ok(++yields < 100);
  return { profile, job, yields };
}

test('water including high lakes contributes neither mountain nor snow', () => {
  const { profile, job } = build(() => ({ height: 1100, tileId: 0 }));
  assert.ok(!job.hasHorizon);
  assert.ok(profile.heights.every(h => h === 0));
  assert.equal(profile.pixels[2], 0);
});

test('canonical coordinates, deterministic budget slices and independent cyclic slopes', () => {
  const sample = (x, z) => ({ height: x > 1500 ? 3010 : z < -200 ? 1010 : 810, tileId: 32 });
  const { profile, yields, job } = build(sample, true);
  assert.ok(yields > 0 && job.hasHorizon);
  assert.deepEqual(profile.pixels, build(sample).profile.pixels);
  assert.equal(profile.pixels[0], 80);
  assert.ok(profile.pixels[1] > 128);
  assert.equal(profile.pixels[6], 255);
  assert.equal(profile.pixels[64 * 4], 255);
  assert.equal(profile.pixels[64 * 4 + 1], 128);
});

test('a cancelled partial bake cannot leak old land into a new ocean profile', () => {
  const profile = new HorizonProfile(config);
  const job = { originX: 0, originZ: 0, relief: {
    generator: { seaLevel: 10 }, sampleMacroColumn: () => ({ height: 1500, tileId: 1 }),
    sample: (x, z, base) => base,
  } };
  assert.equal(profile.advance(job, view, () => true), false);
  const water = () => ({ height: 10, tileId: 0 });
  const next = { originX: 4000, originZ: 0, relief: { ...job.relief, sampleMacroColumn: water } };
  assert.ok(profile.advance(next, view));
  assert.deepEqual(profile.pixels, build(water).profile.pixels);
  assert.ok(!next.hasHorizon);
});
