import assert from 'node:assert/strict';
import test from 'node:test';
import { float, vec2, vec3 } from 'three/tsl';
import { filteredRoughness, mappedNormal, roomSurface } from '../src/editor/world/settlements/view/interior/RoomSurface.js';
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
