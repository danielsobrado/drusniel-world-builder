import assert from 'node:assert/strict';
import test from 'node:test';
import { float, vec2, vec3 } from 'three/tsl';
import { paneCoverage, reflectionHorizon, validateResponse } from '../src/editor/world/settlements/view/interior/RoomReflection.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

test('a reflected ray must face and reach the pane, including at a grazing angle', () => {
  const cast = (distance, x, z, y, roughness = 0.1) => evaluateShaderNode(
    paneCoverage(float(distance), vec2(x, z), float(y), vec2(-1, -1), float(roughness)));
  assert.equal(cast(2, 1, 0.5, 0.5), 1);
  assert.equal(cast(2, -1, 0.5, 0.5), 1);
  assert.equal(cast(2, 1, 0, 0.5), 0);
  assert.equal(cast(2, 1, 0.5, -0.5), 0);
  assert.equal(cast(-2, 1, 0.5, 0.5), 0);
  assert.equal(cast(2, 0, 0, 0), 0);
  const peak = cast(2, 1, 0.5, 0.5, 0.9);
  assert.ok(peak > cast(2, 1, 0, 0.5, 0.9) && peak < 1);
  assert.ok(cast(2, 1, 0, 0.5, 0.9) > 0);
});

test('reject invalid reflection and fire controls', () => {
  for (const [gain, roughness, fireThreshold] of [[-1, 0, 1], [1, NaN, 1], [1, 1, 0]]) {
    assert.throws(() => validateResponse({ fireThreshold, materials: { wood: { gain, roughness } } }));
  }
});

test('mapped reflections fade at the geometric horizon and cannot see through the wall', () => {
  const visibility = (x, rough) => evaluateShaderNode(reflectionHorizon(vec3(x, 0, 1), vec3(1, 0, 0), float(rough)));
  assert.equal(visibility(-0.2, 0.7), 0);
  assert.equal(visibility(0, 0), 0);
  assert.equal(visibility(0.9, 0.7), 1);
  assert.ok(visibility(0.1, 0.7) < visibility(0.1, 0.3));
});
