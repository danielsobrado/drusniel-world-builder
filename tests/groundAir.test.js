import assert from 'node:assert/strict';
import test from 'node:test';
import { positionView } from 'three/tsl';
import { foliageLight, groundAirEmission } from '../src/editor/stylized/forest/foliageLight.js';
import { evaluateShaderNode } from '../test/helpers/evaluateShaderNode.js';

const at = (node, metres) => evaluateShaderNode(node, { values: new Map([[positionView, [0, 0, -metres]]]) });

test('the ground takes the props\' air in-scatter: none near, full past 260 m, scaled by its share', () => {
  foliageLight.airColor.value.setRGB(0.5, 0.6, 0.8);
  foliageLight.fill.value = 0.4;
  foliageLight.airReach.value = 1;
  assert.deepEqual(at(groundAirEmission(), 20), [0, 0, 0]);
  const far = at(groundAirEmission(), 400);
  [0.5, 0.6, 0.8].forEach((air, i) => assert.ok(Math.abs(far[i] - air * 0.4 * 0.26) < 1e-6, `${far}`));
  const half = at(groundAirEmission(0.5), 400);
  half.forEach((value, i) => assert.ok(Math.abs(value - far[i] / 2) < 1e-6));
  assert.deepEqual(at(groundAirEmission(0), 400), [0, 0, 0]);
});
