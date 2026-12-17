import { flicker, FIRE_MEAN } from '../src/editor/world/settlements/view/interior/FireMaterials.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { float, vec2, vec3 } from 'three/tsl';
import { filteredRoughness, mappedNormal, roomSurface, plainFinish } from '../src/editor/world/settlements/view/interior/RoomSurface.js';
import { validateResponse } from '../src/editor/world/settlements/view/interior/RoomReflection.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

test('directional relief follows rotated and mirrored grain and survives collapsed UVs', () => {
  const local = (du, dv) => evaluateShaderNode(mappedNormal(vec3(0, 0, 1), vec3(0.6, 0, 0.8), 1,
    vec3(1, 0, 0), vec3(0, 1, 0), vec2(...du), vec2(...dv)));
  assert.deepEqual(local([1, 0], [0, 1]), [0.6, 0, 0.8]);
  assert.deepEqual(local([0, -1], [1, 0]), [0, 0.6, 0.8]);
  assert.deepEqual(local([-1, 0], [0, 1]), [-0.6, 0, 0.8]);
  assert.deepEqual(local([0, 0], [0, 0]), [0, 0, 1]);
});

test('filtered normals soften reflections and missing textures retain the material fallback', () => {
  const rough = z => evaluateShaderNode(filteredRoughness(float(0.5), vec3(0, 0, z), 0.5));
  assert.equal(rough(1), 0.5);
  assert.ok(rough(0.5) > rough(1) && rough(0) <= 1);
  const spec = { roughness: 0.6, gain: 0.4, normalStrength: 0.3 };
  assert.equal(evaluateShaderNode(roomSurface(spec).roughness), spec.roughness);
  const arm = vec3(0.25, 0.8, 0);
  assert.equal(evaluateShaderNode(roomSurface(spec, arm, vec3(0, 0, 1)).gain), 0.1);
  for (const normalStrength of [-1, 1.1, NaN]) {
    assert.throws(() => validateResponse({ fireThreshold: 1, materials: { wood: { ...spec, normalStrength } } }));
  }
});

test('plain materials retain dielectric response and metal reflects its tint', () => {
  const spec = { roughness: float(0.68), gain: 0.32 };
  const evaluate = (roughness, metal) => plainFinish(spec, vec2(roughness, metal), vec3(0.75, 0.5, 0.2));
  assert.equal(evaluateShaderNode(evaluate(0, 0).roughness), 0.68);
  assert.equal(evaluateShaderNode(evaluate(0.3, 0).roughness), 0.3);
  assert.deepEqual(evaluateShaderNode(evaluate(0.3, 0).f0), [0.04, 0.04, 0.04]);
  assert.deepEqual(evaluateShaderNode(evaluate(0.3, 1).f0), [0.75, 0.5, 0.2]);
  assert.equal(evaluateShaderNode(evaluate(0.3, 1).gain), 1);
});

test('fire phase separates distant surfaces without creating steps across a seam', () => {
  const sample = (x, z, t, spread) => evaluateShaderNode(flicker(spread, vec3(x, 0, z), float(t)));
  for (const [x, z] of [[2, 0], [0, 2]]) {
    let before = 0, after = 0;
    for (let i = 0; i < 600; i++) {
      const t = i / 60;
      const a = sample(0, 0, t, 0);
      const b = sample(x, z, t, 0.68);
      before += (sample(x, z, t, 0) - a) ** 2;
      after += (b - a) ** 2;
      assert.ok(Math.abs(b - FIRE_MEAN) <= 0.09);
      assert.ok(Math.abs(b - sample(x + 0.001, z, t, 0.68)) < 0.0001);
    }
    assert.ok(after > before * 4);
  }
  assert.throws(() => validateResponse({ fireSpread: NaN, fireThreshold: 1, materials: {} }));
});
