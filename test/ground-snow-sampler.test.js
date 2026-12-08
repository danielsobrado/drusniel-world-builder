import assert from 'node:assert/strict';
import test from 'node:test';
import { createGroundSnowSampler } from '../src/editor/materials/GroundSnowSampler.js';

const bake = Object.freeze({
  macro: { seedOffset: 0 },
  classification: Object.freeze({
    snowLine: 700,
    snowFade: 250,
    snowSlopeMax: 0.55,
    snowBiomeCover: Object.freeze({ 11: 1 }),
    snowPatchScale: 60,
    snowPatchStrength: 0,
    snowWindShift: 0,
    snowConcavity: 4,
  }),
});

function sampler({ tile = 6, getHeight = null } = {}) {
  return createGroundSnowSampler({ bake, tileSize: 4, getTile: () => tile, getSeed: () => 1, getHeight });
}

test('ground snow follows the terrain rule: level high ground white, lowland bare, glacier white', () => {
  assert.equal(sampler()(0, 0, 1200), 1);
  assert.equal(sampler()(0, 0, 75), 0);
  assert.equal(sampler({ tile: 11 })(0, 0, 75), 1);
});

test('a steep slope above the snow line sheds its snow, so a tree on it stays bare', () => {
  // A 1:1 slope east-west, well past snowSlopeMax.
  const steep = sampler({ getHeight: (x) => 1200 + x });
  assert.equal(steep(0, 0, 1200), 0);
  // Level ground sampled the same way keeps it.
  assert.equal(sampler({ getHeight: () => 1200 })(0, 0, 1200), 1);
  // Unknown neighbours read as level rather than failing.
  assert.equal(sampler({ getHeight: () => Number.NaN })(0, 0, 1200), 1);
});
