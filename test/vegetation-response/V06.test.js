import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { float, positionLocal, vec2, vec3, vec4 } from 'three/tsl';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { windExposure, windExposureCpu, windExposureNode } from '../../src/editor/weather/wind/windExposure.js';
import { buildShader } from '../helpers/buildShader.js';
import { evaluateShaderNode as evaluate } from '../helpers/evaluateShaderNode.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const wind = DEFAULT_VEGETATION_RESPONSE_SETTINGS.wind;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('gate values: flat ground, no lee: root factors 1, 0.65, 0.22; exposed crown 1.08; full open lee 0.45', () => {
  assert.ok(near(windExposureCpu(wind, { canopy: 0 }), 1));
  assert.ok(near(windExposureCpu(wind, { canopy: 0.5 }), wind.edge));
  assert.ok(near(windExposureCpu(wind, { canopy: 1 }), wind.floor));
  assert.ok(near(windExposureCpu(wind, { canopy: 0, h: 1 }), wind.crown));
  assert.ok(near(windExposureCpu(wind, { canopy: 1, h: 1 }), wind.crown), 'a crown top is out of its own shelter');
  assert.ok(near(windExposureCpu(wind, { canopy: 0, upwindContact: 1 }), wind.lee));
  assert.deepEqual([wind.edge, wind.floor, wind.crown, wind.lee], [0.65, 0.22, 1.08, 0.45]);
});

test('windward slopes expose open ground only, lee slopes do not, and the result is clamped and continuous', () => {
  const s = Math.SQRT1_2;
  const facingWind = [-s, s, 0];
  assert.ok(near(windExposureCpu(wind, { normal: facingWind, direction: [1, 0] }), Math.min(wind.max, 1 + (wind.exposed - 1) * s)));
  assert.ok(near(windExposureCpu(wind, { normal: [s, s, 0], direction: [1, 0] }), 1), 'lee slope adds nothing');
  assert.ok(near(windExposureCpu(wind, { canopy: 1, normal: facingWind, direction: [1, 0] }), wind.floor), 'under canopy the slope is sheltered');
  let previous = windExposureCpu(wind, { canopy: 0 });
  for (let c = 0.01; c <= 1.0001; c += 0.01) {
    const value = windExposureCpu(wind, { canopy: c });
    assert.ok(value <= previous + 1e-12 && previous - value < 0.05, `canopy ${c.toFixed(2)}`);
    assert.ok(value >= wind.min && value <= wind.max);
    previous = value;
  }
});

test('invalid local context returns 1; missing upwind data gives no lee', () => {
  assert.equal(windExposureCpu(wind, { canopy: 1, upwindContact: 1, validity: 0 }), 1);
  assert.ok(near(windExposureCpu(wind, { canopy: 0, upwindContact: 0 }), 1));
});

test('the shader formula matches the CPU reference', () => {
  arm('V06');
  const cases = [
    { canopy: 0, h: 0 }, { canopy: 0.5, h: 0 }, { canopy: 1, h: 0 }, { canopy: 0.7, h: 0.6, upwindContact: 0.4 },
    { canopy: 0.2, h: 0, normal: [-0.6, 0.8, 0], direction: [1, 0] }, { canopy: 0.9, h: 1, validity: 0.5, upwindContact: 1 },
  ];
  for (const c of cases) {
    const normal = c.normal ?? [0, 1, 0], direction = c.direction ?? [1, 0];
    const node = windExposureNode({
      canopy: float(c.canopy), upwindContact: float(c.upwindContact ?? 0), normal: vec3(...normal),
      validity: float(c.validity ?? 1), direction: vec2(...direction), h: float(c.h),
    });
    const gpu = evaluate(node), cpu = windExposureCpu(wind, c);
    assert.ok(Math.abs(gpu - cpu) < 1e-5, `${JSON.stringify(c)}: ${gpu} vs ${cpu}`);
  }
  arm('off');
});

test('off: no factor and no consumer; V06: one factor per call site with its family', () => {
  arm('off');
  assert.equal(windExposure(vec2(0, 0), vec2(1, 0), { family: 'treeSway' }), null);
  assert.deepEqual(vegetationResponseState().consumers, {});
  arm('V06');
  assert.ok(windExposure(vec2(0, 0), vec2(1, 0), { h: float(0.5), family: 'treeSway' }));
  assert.ok(windExposure(vec2(0, 0), vec2(1, 0), { canonical: true, family: 'meadowBlade' }));
  assert.deepEqual([...vegetationResponseState().consumers.V06].sort(), ['meadowBlade', 'treeSway']);
  arm('off');
});

test('negative control: V05 alone leaves wind as it was', () => {
  arm('V05');
  assert.equal(windExposure(vec2(0, 0), vec2(1, 0), { family: 'plant' }), null);
  arm('off');
});

test('a plant vertex reads one whole context and only the contact upwind of it', () => {
  arm('V06');
  const loads = options => {
    const material = new THREE.MeshBasicNodeMaterial();
    material.fragmentNode = vec4(1);
    material.positionNode = positionLocal.mul(windExposure(positionLocal.xz, vec2(1, 0), { family: 'plant', ...options }));
    const { vertexShader } = buildShader(new THREE.Mesh(new THREE.PlaneGeometry(), material));
    return vertexShader.match(/textureLoad\(/g)?.length ?? 0;
  };
  assert.equal(loads({}), 12, 'four geo and four eco texels at the root, four eco texels upwind');
  const context = { canopy: float(0), normal: vec3(0, 1, 0), validity: float(1) };
  assert.equal(loads({ context }), 4, 'a material that already holds the root context adds the upwind contact alone');
  arm('off');
});
