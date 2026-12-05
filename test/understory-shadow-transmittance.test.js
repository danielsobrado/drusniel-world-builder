import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { float, uniform } from 'three/tsl';
import {
  applyCanopyGatedLeafShadowTransmittance,
} from '../src/editor/stylized/forest/understoryShadowTransmittance.js';
import { setFoliageCalibrationOverride } from '../src/editor/stylized/forest/foliageCalibration.js';
import { cloneBushMaterial, createBushProxyMaterial } from '../src/editor/stylized/BushRenderAssets.js';
import { applyUnderstoryPalette, cloneAuthoredNodeMaterial } from '../src/editor/stylized/AuthoredFoliageMaterial.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

test('canopy-gated leaf shadow transmittance suppresses building-shadow glow while keeping forest lift', () => {
  setFoliageCalibrationOverride({ leafShadowTransmittance: 0.15 });
  try {
    const uCanopy = uniform(0);
    const uValidity = uniform(1);
    const uShadow = uniform(0);
    const material = new THREE.MeshLambertNodeMaterial();
    applyCanopyGatedLeafShadowTransmittance(material, { canopy: uCanopy, validity: uValidity }, float(0));
    assert.equal(material.userData.leafShadowTransmittance, true);
    assert.equal(material.userData.leafShadowCanopyGated, true);

    const out = material.receivedShadowNode(uShadow);
    const evalShadow = (shadow, canopy, validity) => evaluateShaderNode(out, {
      values: new Map([
        [uShadow, shadow],
        [uCanopy, canopy],
        [uValidity, validity],
      ]),
    });

    // Open town square / building shadow (canopy = 0, valid WSC): no artificial lift.
    assert.ok(Math.abs(evalShadow(0, 0, 1) - 0) < 1e-6);
    // Forest interior (canopy >= 0.35, valid WSC): full C2 lift (0.15).
    assert.ok(Math.abs(evalShadow(0, 0.5, 1) - 0.15) < 1e-6);
    // Forest edge (canopy = 0.20, valid WSC): smooth half-way ramp (0.075).
    const edge = evalShadow(0, 0.2, 1);
    assert.ok(edge > 0.05 && edge < 0.10, `expected smooth ramp at forest edge, got ${edge}`);
    // Outside WSC window (validity = 0): falls back to full transmittance (0.15).
    assert.ok(Math.abs(evalShadow(0, 0, 0) - 0.15) < 1e-6);
    // Sunlit pixel (shadow = 1): always remains 1.0.
    assert.ok(Math.abs(evalShadow(1, 0, 1) - 1) < 1e-6);
    assert.ok(Math.abs(evalShadow(1, 0.8, 1) - 1) < 1e-6);
  } finally {
    setFoliageCalibrationOverride(null);
  }
});

test('authored understory and bush near/proxy materials enable canopy-gated shadow transmittance', () => {
  const source = new THREE.MeshBasicMaterial({ color: '#448822' });
  const config = {};
  const authored = applyUnderstoryPalette(cloneAuthoredNodeMaterial(source, { lit: true }), config);
  const near = cloneBushMaterial(source, { config });
  const proxy = createBushProxyMaterial(source, { config });
  for (const material of [authored, near, proxy]) {
    assert.equal(material.userData.leafShadowTransmittance, true);
    assert.equal(material.userData.leafShadowCanopyGated, true);
  }
});

test('a floor with its own canopy map gates leaf transmittance by that canopy alone', () => {
  setFoliageCalibrationOverride({ leafShadowTransmittance: 0.15 });
  try {
    const uCanopy = uniform(0);
    const uShadow = uniform(0);
    const material = new THREE.MeshLambertNodeMaterial();
    applyCanopyGatedLeafShadowTransmittance(material, { canopy: uCanopy }, float(0));
    assert.equal(material.userData.leafShadowCanopyGated, true);
    const out = material.receivedShadowNode(uShadow);
    const at = (shadow, canopy) => evaluateShaderNode(out, { values: new Map([[uShadow, shadow], [uCanopy, canopy]]) });
    // A house's shadow on open ground stays whole; a crown's lets 15 % of the sun through.
    assert.ok(Math.abs(at(0, 0)) < 1e-6);
    assert.ok(Math.abs(at(0, 1) - 0.15) < 1e-6);
    // Half shadow under the canopy: 1 − (1 − 0.5)(1 − 0.15).
    assert.ok(Math.abs(at(0.5, 1) - (1 - 0.5 * 0.85)) < 1e-6);
    assert.ok(Math.abs(at(1, 1) - 1) < 1e-6);
  } finally {
    setFoliageCalibrationOverride(null);
  }
});

test('sunflecks dapple a closed floor: a gap lets most of the sun through, none in the open', () => {
  setFoliageCalibrationOverride({ leafShadowTransmittance: 0.15, leafSunFleck: 1 });
  try {
    const uCanopy = uniform(1);
    const uShadow = uniform(0);
    const uFleck = uniform(0);
    const material = new THREE.MeshLambertNodeMaterial();
    applyCanopyGatedLeafShadowTransmittance(material, { canopy: uCanopy }, uFleck);
    const out = material.receivedShadowNode(uShadow);
    const at = (fleck, canopy) => evaluateShaderNode(out, { values: new Map([[uShadow, 0], [uCanopy, canopy], [uFleck, fleck]]) });
    assert.ok(Math.abs(at(1, 1) - 0.9) < 1e-6, 'a gap lets most of the sun through');
    assert.ok(Math.abs(at(0, 1) - 0.15) < 1e-6, 'elsewhere the leaves keep τ');
    assert.ok(Math.abs(at(1, 0)) < 1e-6, 'no flecks without canopy');
  } finally {
    setFoliageCalibrationOverride(null);
  }
});

test('a closed crown shades deeper than the global intensity between flecks, nowhere else', () => {
  setFoliageCalibrationOverride({ leafShadowTransmittance: 0.15, leafSunFleck: 1, leafShadeDepth: 2 });
  try {
    const [uShadow, uCanopy, uValidity, uFleck] = [uniform(0), uniform(0), uniform(1), uniform(0)];
    const material = new THREE.MeshLambertNodeMaterial();
    applyCanopyGatedLeafShadowTransmittance(material, { canopy: uCanopy, validity: uValidity }, uFleck);
    const out = material.receivedShadowNode(uShadow);
    const at = (shadow, canopy, validity, fleck) => evaluateShaderNode(out, {
      values: new Map([[uShadow, shadow], [uCanopy, canopy], [uValidity, validity], [uFleck, fleck]]),
    });
    // A cast shadow of 0.55 (intensity 0.45) under closed canopy: occlusion doubled, then τ.
    assert.ok(Math.abs(at(0.55, 1, 1, 0) - (1 - 0.9 * 0.85)) < 1e-6);
    // In a fleck the crown gap lets the sun through: no extra depth.
    assert.ok(Math.abs(at(0.55, 1, 1, 1) - (1 - 0.45 * 0.1)) < 1e-6);
    // Open ground (a wall's shadow) and outside the WSC window keep the cast depth.
    assert.ok(Math.abs(at(0.55, 0, 1, 0) - 0.55) < 1e-6);
    assert.ok(Math.abs(at(0.55, 0, 0, 0) - (1 - 0.45 * 0.85)) < 1e-6);
    // Full sun stays full sun.
    assert.ok(Math.abs(at(1, 1, 1, 0) - 1) < 1e-6);
  } finally {
    setFoliageCalibrationOverride(null);
  }
});

test('crown shadow rims wander by leaf noise only under a known canopy, along the surface', async () => {
  const { positionWorld, normalWorld, vec3 } = await import('three/tsl');
  const { foliageLight } = await import('../src/editor/stylized/forest/foliageLight.js');
  setFoliageCalibrationOverride({ leafShadowTransmittance: 0.15, leafShadowEdge: 0.3 });
  try {
    const uCanopy = uniform(0);
    const noise = () => vec3(0.5, 1, 0.5); // leaf breakup pushes +x only
    const material = new THREE.MeshLambertNodeMaterial();
    applyCanopyGatedLeafShadowTransmittance(material, { canopy: uCanopy }, float(0), { noise });
    const at = (canopy, normal) => evaluateShaderNode(material.receivedShadowPositionNode, {
      values: new Map([[uCanopy, canopy], [positionWorld, [10, 2, -4]], [normalWorld, normal], [foliageLight.sunDirection, [0, 1, 0]]]),
    });
    // Open ground (no canopy): the lookup is the pixel itself, so a house's shadow is untouched.
    assert.deepEqual(at(0, [0, 1, 0]), [10, 2, -4]);
    // Closed canopy on flat ground: 0.3 m along x.
    const flat = at(1, [0, 1, 0]);
    assert.ok(Math.abs(flat[0] - 10.3) < 1e-6 && flat[1] === 2 && flat[2] === -4, `${flat}`);
    // On a slope the offset stays in the surface's plane: no self-shadowing.
    const n = [Math.SQRT1_2, Math.SQRT1_2, 0];
    const slope = at(1, n);
    const offset = slope.map((v, i) => v - [10, 2, -4][i]);
    assert.ok(Math.abs(offset.reduce((s, v, i) => s + v * n[i], 0)) < 1e-6);
  } finally {
    setFoliageCalibrationOverride(null);
  }
});

test('flecks follow the sun down to the floor and threshold the shade layer', async () => {
  const { positionWorld, vec3 } = await import('three/tsl');
  const { foliageLight } = await import('../src/editor/stylized/forest/foliageLight.js');
  const { sunFleckField, sunProjectedXZ } = await import('../src/editor/stylized/forest/understoryShadowTransmittance.js');
  // A plant 2 m up under a 45° sun reads the gap 2 m sunward of its shadow on the floor.
  const sun = [Math.SQRT1_2, Math.SQRT1_2, 0];
  const xz = evaluateShaderNode(sunProjectedXZ(float(2)), { values: new Map([[positionWorld, [5, 1, 3]], [foliageLight.sunDirection, sun]]) });
  assert.ok(Math.abs(xz[0] - 3) < 1e-6 && Math.abs(xz[1] - 3) < 1e-6, `${xz}`);
  setFoliageCalibrationOverride({ leafSunFleckThreshold: 0.5 });
  try {
    const fleck = (r) => evaluateShaderNode(sunFleckField(positionWorld.xz, { noise: () => vec3(r, 0.5, 0.5) }),
      { values: new Map([[positionWorld, [1, 0, 1]]]) });
    assert.equal(fleck(0.9), 1);
    assert.equal(fleck(0.2), 0);
  } finally {
    setFoliageCalibrationOverride(null);
  }
});
