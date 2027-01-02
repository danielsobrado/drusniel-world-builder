import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { float, smoothstep, step } from 'three/tsl';
import { UNTILE_FRAMES, untileFrameOffset } from '../src/editor/world/settlements/paving/pavingUntiling.js';
import { PAVING_ORDER, createPavingMaterial, createShadeMaterial, snowedBorder } from '../src/editor/world/settlements/paving/SettlementPavingMaterial.js';
import { createDoorGlowMaterial } from '../src/editor/world/settlements/paving/DoorGlowMaterial.js';
import { buildShader } from './helpers/buildShader.js';
import { evaluateShaderNode as evaluate } from './helpers/evaluateShaderNode.js';

const wrap = (v) => v - Math.floor(v);
const torusDistance = (a, b) => Math.hypot(...a.map((v, i) => {
  const d = Math.abs(wrap(v) - wrap(b[i]));
  return Math.min(d, 1 - d);
}));

test('every untiling frame the index reaches lays the set at a distinct offset', () => {
  const frames = [];
  for (let i = -UNTILE_FRAMES; i <= UNTILE_FRAMES; i += 1) frames.push(untileFrameOffset(i));
  let nearest = Infinity;
  for (let a = 0; a < frames.length; a += 1) {
    for (let b = a + 1; b < frames.length; b += 1) nearest = Math.min(nearest, torusDistance(frames[a], frames[b]));
  }
  // Two frames closer than a tenth of a tile would read as the same copy.
  assert.ok(nearest > 0.1, `closest pair of frames is ${nearest.toFixed(3)} tiles apart`);
});

test('paving takes colour, relief and occlusion from the untiled frames', () => {
  const set = { name: 'probe', color: new THREE.Texture(), normal: new THREE.Texture(), arm: new THREE.Texture() };
  for (const layer of ['earth', 'cobble', 'flagstone']) {
    const material = createPavingMaterial(layer, set, 'granite');
    assert.ok(material.normalNode, `${layer} has no untiled normal`);
    assert.ok(material.aoNode, `${layer} has no untiled occlusion`);
    assert.ok(material.colorNode && material.opacityNode && material.roughnessNode);
  }
});

test('layers are kept over the ground at their corners, never triangle by triangle, and their vertices generate for WebGPU', () => {
  const set = { name: 'probe', color: new THREE.Texture(), normal: new THREE.Texture(), arm: new THREE.Texture() };
  for (const material of [createPavingMaterial('cobble', set, 'granite'), createShadeMaterial(), createDoorGlowMaterial()]) {
    assert.ok(material.vertexNode && !material.polygonOffset, material.name);
  }
  const geometry = new THREE.PlaneGeometry();
  geometry.setAttribute('pavingEdge', new THREE.Float32BufferAttribute(new Float32Array(4), 1));
  assert.match(buildShader(new THREE.Mesh(geometry, createShadeMaterial())).vertexShader, /@location\( *\d+ *\) normal/);
});

test('a snowed-in pavement ends in drifts, never at the straight side of its ribbon', () => {
  const held = (edge, lobe, lying, proud = 0.1) => evaluate(step(smoothstep(0.05, 1, float(edge)),
    snowedBorder(float(proud), float(lying), float(lobe), float(edge))));
  for (const lobe of [0, 0.5, 1]) {
    assert.equal(held(0.75, lobe, 1), 1, 'whole up to its last strip');
    assert.equal(held(1, lobe, 1), 0, 'gone at the very side');
  }
  // Between them the noise decides, so the line wanders, and no stone stands out of it.
  assert.notEqual(held(0.87, 0.05, 1), held(0.87, 1, 1));
  assert.equal(held(0.95, 0.05, 1, 0.99), 0);
  // Without snow only the stones standing proud are left.
  assert.equal(held(0.4, 1, 0), 0);
  assert.equal(held(0.4, 0, 0, 0.5), 1);
});

test('stones are drawn over the earth whichever lies higher', () => {
  const set = { name: 'probe', color: new THREE.Texture(), normal: new THREE.Texture(), arm: new THREE.Texture() };
  const earth = createPavingMaterial('earth', set, 'granite');
  // Three draws every transparent mesh after the opaque ones, so a blended earth among them would lie over the stones.
  assert.equal(earth.transparent, false);
  assert.equal(earth.depthWrite, false);
  assert.equal(earth.blending, THREE.CustomBlending);
  for (const layer of ['cobble', 'flagstone']) {
    const stones = createPavingMaterial(layer, set, 'granite');
    assert.ok(!stones.transparent && stones.depthWrite);
    assert.ok(PAVING_ORDER[layer] > PAVING_ORDER.earth && PAVING_ORDER.earth > 0);
  }
});
