import test from 'node:test';
import assert from 'node:assert/strict';
import { HorizonProfile } from '../src/editor/world/vista/HorizonProfile.js';

const config = { columns: 64, radii: [1.2, 1.6], ceilingMeters: 2550 };
const view = {
  radius: 1000, worldStore: { tileSize: 1 }, snowBiomeCover: {},
  snowLine: 800, snowFade: 200, vistaConfig: { cavityStrength: 0.3 },
};
function build(sample, sliced = false, options = config) {
  const profile = new HorizonProfile(options);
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

const high = { ...config, quality: 'high', radialSearchMeters: 25 };

test('high profiles conserve the byte carry and ceiling across linear filtering', () => {
  const { profile } = build(x => ({ tileId: 32,
    height: 10 + (x === 1300 ? 255 : 256) * high.ceilingMeters / 65535 }), false,
  { ...high, radialSearchMeters: 0 });
  const [hi, lo, , , hi2, lo2] = profile.pixels;
  assert.deepEqual([hi, lo, hi2, lo2], [0, 255, 1, 0]);
  assert.equal(((hi + hi2) * 256 + lo + lo2) / 2, 255.5);
  const capped = build(() => ({ tileId: 1, height: 9000 }), false, high);
  assert.deepEqual([...capped.profile.pixels.slice(0, 2)], [255, 255]);
});

test('a high annulus preserves open water and never searches lake columns', () => {
  const { job, profile } = build(() => ({ tileId: 0, height: 5000 }), true, high);
  assert.equal(job.horizonSamples, high.columns * high.radii.length);
  assert.ok(!job.hasHorizon);
  assert.ok(profile.heights.every(h => h === 0));
});

test('radial peak selects snow from the winning tile and remains deterministic', () => {
  const sample = x => x === 1325 ? { height: 1400, tileId: 32 } : { height: 100, tileId: 4 };
  const { job, profile } = build(sample, true, high);
  const whole = build(sample, false, high).profile;
  assert.equal(job.horizonSamples, high.columns * high.radii.length * 3);
  assert.ok(Math.abs(profile.heights[0] - 1390 * 1200 / 1225) < 0.001);
  assert.equal(profile.pixels[3], 255);
  assert.deepEqual(whole.pixels, profile.pixels);
  assert.deepEqual(whole.detail, profile.detail);
});

test('directional blockers wrap around the same ring without sampling the next one', () => {
  const { profile } = build((x, z) => ({ height: x > 1290 && z > -200 && x < 1300 ? 1500 : 100,
    tileId: 3 }), false, { ...high, radialSearchMeters: 0 });
  assert.ok(profile.detail[2] > 0);
  assert.equal(profile.detail[3], 0);
  assert.equal(profile.detail[64 * 4 + 2], 0);
});
