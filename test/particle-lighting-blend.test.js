import assert from 'node:assert/strict';
import test from 'node:test';
import { blendParticleLighting } from '../src/editor/vfx/render/ParticleLightingBlend.js';

// Scalar node stand-in: each colour channel obeys the same lighting algebra.
class Scalar {
  constructor(value) { this.value = value; }
  add(node) { return new Scalar(this.value + node.value); }
  mul(node) { return new Scalar(this.value * node.value); }
  oneMinus() { return new Scalar(1 - this.value); }
}
const scalar = (value) => new Scalar(value);
const lights = [
  { strength: 2.4, facing: 0.1 }, { strength: 0, facing: 0.8 },
  { strength: 0.03, facing: 1 }, { strength: 8.5, facing: 0.65 },
];
const evaluateLights = (transmit) => lights.reduce((sum, { strength, facing }) =>
  sum + strength * (facing * (1 - transmit) + transmit), 0);

function evaluate(billow, density, ambient, sunColor, solidSun, volumeSun) {
  const occlusion = 1 - 0.2 * density;
  const transmit = 1 - 0.5 * density;
  let calls = 0;
  const result = blendParticleLighting({
    ambient: scalar(ambient), sunColor: scalar(sunColor),
    solidSun: scalar(solidSun), volumeSun: scalar(volumeSun),
    occlusion: scalar(occlusion), transmit: scalar(transmit), billow: scalar(billow),
    effectLights: (value) => { calls++; return scalar(evaluateLights(value.value)); },
  });
  const solid = ambient + sunColor * solidSun + evaluateLights(0);
  const volume = ambient * occlusion + sunColor * volumeSun + evaluateLights(transmit);
  return { actual: result.value, reference: solid * (1 - billow) + volume * billow, calls };
}

test('solid and volume endpoints preserve the original lighting', () => {
  for (const billow of [0, 1]) {
    for (const density of [0, 0.5, 1]) {
      const { actual, reference } = evaluate(billow, density, 0.4, 1.8, 0.62, 0.95);
      assert.ok(Math.abs(actual - reference) < 1e-12);
    }
  }
});

test('fractional billow and HDR channels retain the original blend', () => {
  for (const billow of [0.001, 0.25, 0.5, 0.75, 0.999]) {
    for (const density of [0, 0.2, 0.8, 1]) {
      for (const [ambient, sunColor] of [[0, 0], [0.25, 1.5], [0.6, 8]]) {
        const { actual, reference } = evaluate(billow, density, ambient, sunColor, 0.15, 1.4);
        assert.ok(Math.abs(actual - reference) < 1e-12);
      }
    }
  }
});

test('the shared virtual light loop is constructed exactly once', () => {
  for (const billow of [0, 0.5, 1]) {
    assert.equal(evaluate(billow, 0.4, 0.5, 1, 0.7, 0.9).calls, 1);
  }
});
