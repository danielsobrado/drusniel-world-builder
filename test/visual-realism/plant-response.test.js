// P9 tests (docs/plans/visual-realism/08-optics-vegetation-2026-12-20.md, P9, and the
// P8–P12 vectors of 12-examples-2026-12-20.md). Pure deterministic inputs; the paired
// close-foliage captures and publication stay with their own ledgers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { validateVisualRealismConfig } from '../../src/render/realism/validateVisualRealismConfig.js';
import {
  bladeCurl, canopyTerm, competition, leafDamaged, leafThicknessMm, maturity, notchAccepted, plantSeeds, senescentPigment,
  shootDirection, succession, successionPotentials, transmissionMultiplier,
} from '../../src/render/realism/vegetation/plantResponse.js';

const P9 = validateVisualRealismConfig(yaml.load(readFileSync(new URL('../../config/visual-realism.yaml', import.meta.url), 'utf8'))).parameters.P9;
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`);

test('vectors: .25 mm leaf at s = 0 gains 1, the root never curls, succession 0/50/500 years', () => {
  assert.equal(transmissionMultiplier(P9, 0.25, 0), 1);
  assert.equal(bladeCurl(P9, 0.04, 0.7, 0, 1), 0);
  assert.equal(succession(P9, 0), 0);
  near(succession(P9, 50), 0.444693627);
  near(succession(P9, 500), 0.997211783);
  assert.equal(succession(P9, -10), 0);
});

test('thickness is monotone in maturity and transmission falls with thickness, clamped', () => {
  let lastThickness = 0;
  let lastGain = Infinity;
  for (const U of [0, 0.25, 0.5, 0.75, 1]) {
    const t = leafThicknessMm(P9, maturity(P9, U), 0.5);
    assert.ok(t > lastThickness);
    const gain = transmissionMultiplier(P9, t, 0);
    assert.ok(gain <= lastGain && gain >= 0.6 && gain <= 1.2);
    lastThickness = t;
    lastGain = gain;
  }
  assert.equal(leafThicknessMm(P9, 0.9, 0.9, 0.4), 0.4, 'existing thickness wins');
  assert.equal(maturity(P9, 0.3, 0.8), 0.8, 'existing age wins');
});

test('seeds: deterministic, order independent and camera independent', () => {
  const a = plantSeeds(7, 'oak-112', 'deciduous', 3);
  const leaves = [5, 3, 9].map(i => plantSeeds(7, 'oak-112', 'deciduous', i).Uleaf);
  const reordered = [9, 5, 3].map(i => plantSeeds(7, 'oak-112', 'deciduous', i).Uleaf);
  assert.deepEqual(plantSeeds(7, 'oak-112', 'deciduous', 3), a);
  assert.equal(leaves[1], a.Uleaf);
  assert.deepEqual([...leaves].sort(), [...reordered].sort());
  assert.notEqual(plantSeeds(7, 'oak-113', 'deciduous', 3).U, a.U);
  assert.equal(plantSeeds.length, 3, 'no camera or clock argument exists');
});

test('pigment moves toward litter; protected accents keep their hue', () => {
  const green = [0.1, 0.35, 0.08];
  const litter = [0.42, 0.3, 0.15];
  assert.deepEqual(senescentPigment(P9, green, litter, 0, 0.5), green);
  const autumn = senescentPigment(P9, green, litter, 1, 1);
  near(autumn[0], 0.1 + (0.42 - 0.1) * 0.6);
  assert.deepEqual(senescentPigment(P9, green, litter, 1, 1, true), green);
});

test('damage selection, the 1 % coverage gate and crowding', () => {
  assert.equal(leafDamaged(P9, 0.01, 1, 1), true);
  assert.equal(leafDamaged(P9, 0.09, 1, 1), false);
  assert.equal(notchAccepted(P9, 0.5, 0.496), true);
  assert.equal(notchAccepted(P9, 0.5, 0.49), false);
  assert.equal(competition(P9, 12), 1);
  near(canopyTerm(P9, 0.05, 1), 0.15);
  assert.equal(canopyTerm(P9, 0.4, 1), 0.4);
});

test('shoot bias only from persistent structure, never from camera-local state', () => {
  const growth = [0, 1, 0];
  assert.deepEqual(shootDirection(P9, growth, [1, 0, 0], 1, 0, false), growth);
  const biased = shootDirection(P9, growth, [1, 0, 0], 1, 0, true);
  assert.ok(biased[0] > 0 && Math.abs(Math.hypot(...biased) - 1) < 1e-12);
  assert.deepEqual(shootDirection(P9, growth, [1, 0, 0], 1, 1, true), growth, 'fully open sky, no bias');
});

test('succession potentials stay within the existing masks and closed paths stay closed', () => {
  const u = succession(P9, 120);
  const p = successionPotentials(u, { moisture: 0.6, cover: 0.4, traffic: 1, skyVisibility: 0.8 });
  assert.equal(p.understory, 0, 'a used path grows no understory');
  assert.ok(p.moss <= u && p.litter <= u);
});
