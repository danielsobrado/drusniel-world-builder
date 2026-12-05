import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { float, normalWorld, vec3 } from 'three/tsl';

import {
  BASELINE_FOLIAGE_CALIBRATION,
  FOLIAGE_CALIBRATION_KEYS,
  FOLIAGE_CALIBRATION_RANGES,
  resolveFoliageCalibration,
} from '../src/editor/stylized/forest/foliageCalibrationParameters.js';
import {
  applyLeafShadowTransmittance,
  configureFoliageCalibration,
  foliageCalibration,
  setFoliageCalibrationOverride,
} from '../src/editor/stylized/forest/foliageCalibration.js';
import { gradeCanopy, resolveCanopyGrade } from '../src/editor/stylized/forest/canopyGrade.js';
import { foliageVisualState, setFoliageVisualOverride, treeFoliageSurfaceEmission } from '../src/editor/stylized/forest/foliageLight.js';
import { foliageMaterialClass } from '../src/editor/stylized/forest/FoliageNodeMaterial.js';
import { validateSweep } from '../scripts/lib/vegetation-lab-config.mjs';
import { evaluateShaderNode as evaluate } from '../test/helpers/evaluateShaderNode.js';

const root = new URL('../', import.meta.url);
const stylized = yaml.load(readFileSync(new URL('editor.config.yaml', root), 'utf8')).stylizedSurface;
const sweep = validateSweep(yaml.load(readFileSync(new URL('config/qa/foliage-lighting-sweep.yaml', root), 'utf8')));
const A11 = sweep.variants.find(variant => variant.id === 'a11-combined').parameters;
const luma = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const grade = resolveCanopyGrade(undefined);
// Linear leaf pigments: yellow-green, mid green, blue-green, olive.
const HUES = [[1, 1, 0.25], [0.55, 1, 0.35], [0.3, 1, 0.6], [0.85, 0.8, 0.35]];

function withCalibration(values, run) {
  setFoliageCalibrationOverride(values);
  try { return run(); } finally { setFoliageCalibrationOverride(null); }
}
const graded = (hue, target) => evaluate(gradeCanopy(vec3(...hue.map(v => v * target / luma(hue))), grade));
const chromaSpread = outputs => {
  const ratios = outputs.map(c => c.map(v => v / Math.max(...c)));
  return Math.max(...[0, 2].map(i => Math.max(...ratios.map(r => r[i])) - Math.min(...ratios.map(r => r[i]))));
};

test('baseline calibration reproduces the pre-review shader constants', () => {
  assert.deepEqual(BASELINE_FOLIAGE_CALIBRATION, {
    canopyExposure: 3.2, canopyCurve: 0.82, canopyPigment: 0, crownHeightGrade: 1, crownCoreGrade: 1, shrubVolumeGrade: 0,
    interiorSunFloor: 0.56, leafShadowTransmittance: 0, leafSunFleck: 0, leafSunFleckScale: 1.6, leafSunFleckThreshold: 0.69, leafShadeDepth: 1, leafShadowEdge: 0, leafTransmission: 0.28, leafSkyFill: 0.88,
  });
  for (const key of FOLIAGE_CALIBRATION_KEYS) assert.equal(foliageCalibration[key].value, BASELINE_FOLIAGE_CALIBRATION[key], key);
});

test('the configured calibration is complete, in range, and rejects unknown or bad values', () => {
  const configured = resolveFoliageCalibration(stylized.trees.foliageCalibration);
  assert.deepEqual(Object.keys(stylized.trees.foliageCalibration).sort(), [...FOLIAGE_CALIBRATION_KEYS].sort());
  for (const key of FOLIAGE_CALIBRATION_KEYS) {
    const { min, max } = FOLIAGE_CALIBRATION_RANGES[key];
    assert.ok(configured[key] >= min && configured[key] <= max, key);
  }
  assert.throws(() => resolveFoliageCalibration({ crownGlow: 1 }), /unknown key/);
  assert.throws(() => resolveFoliageCalibration({ interiorSunFloor: Number.NaN }), /interiorSunFloor/);
  assert.throws(() => resolveFoliageCalibration({ leafShadowTransmittance: 0.9 }), /leafShadowTransmittance/);
  assert.throws(() => resolveCanopyGrade({ exposure: 2 }), /foliageCalibration\.canopyExposure/);
});

test('configuration publishes uniforms and a lab override wins until it is cleared', () => {
  try {
    configureFoliageCalibration({ interiorSunFloor: 0.7 });
    assert.equal(foliageCalibration.interiorSunFloor.value, 0.7);
    setFoliageCalibrationOverride({ interiorSunFloor: 0.9 });
    assert.equal(foliageCalibration.interiorSunFloor.value, 0.9);
    setFoliageCalibrationOverride(null);
    assert.equal(foliageCalibration.interiorSunFloor.value, 0.7);
  } finally {
    setFoliageCalibrationOverride(null);
    configureFoliageCalibration(undefined);
  }
});

test('the visual override validates multipliers and calibration together before changing anything', () => {
  try {
    assert.throws(() => setFoliageVisualOverride({ canopyPigment: 0.5, sharedFill: 9 }), /sharedFill/);
    assert.equal(foliageCalibration.canopyPigment.value, 0, 'a rejected override leaves calibration untouched');
    assert.throws(() => setFoliageVisualOverride({ canopyPigment: 5 }), /canopyPigment/);
    assert.throws(() => setFoliageVisualOverride([]), /Invalid foliage visual override/);
    setFoliageVisualOverride({ canopyPigment: 0.5, sharedFill: 1.2, crownFill: 1.5 });
    assert.equal(foliageVisualState().calibration.canopyPigment, 0.5);
    assert.equal(foliageVisualState().override.sharedFill, 1.2);
    assert.equal(foliageVisualState().crownFill, 1.5);
  } finally {
    setFoliageVisualOverride(null);
  }
  assert.equal(foliageCalibration.canopyPigment.value, 0);
});

test('the canopy grade stays continuous, monotonic and finite for every calibration in the sweep', () => {
  const profiles = [{}, ...sweep.variants.map(variant => variant.parameters)];
  for (const profile of profiles) withCalibration(Object.fromEntries(
    Object.entries(profile).filter(([key]) => key in FOLIAGE_CALIBRATION_RANGES)), () => {
    for (const hue of HUES) {
      let previous = null;
      for (let i = 0; i <= 400; i++) {
        const out = graded(hue, i * 0.4 / 400 + 1e-6);
        assert.ok(out.every(Number.isFinite), 'finite');
        const value = luma(out);
        if (previous !== null) {
          assert.ok(value - previous > -1e-6, `monotonic luminance (${JSON.stringify(profile)})`);
          assert.ok(value - previous < 0.012, `no luminance jump at a threshold (${JSON.stringify(profile)})`);
        }
        previous = value;
      }
    }
    for (const extreme of [[0, 0, 0], [1, 1, 1], [0, 0, 1], [1, 0, 0], [0.01, 0.4, 0]]) {
      assert.ok(evaluate(gradeCanopy(vec3(...extreme), grade)).every(v => Number.isFinite(v) && v >= 0 && v <= 1), String(extreme));
    }
  });
});

test('baseline grade collapses leaf hues onto one ramp; pigment keeps them at the same value', () => {
  const lit = hues => hues.map(hue => graded(hue, 0.2));
  const flat = lit(HUES);
  const source = chromaSpread(HUES);
  assert.ok(chromaSpread(flat) < 0.12 * source, 'the root cause: every hue becomes the ramp colour');
  withCalibration({ canopyPigment: 0.5 }, () => {
    const kept = lit(HUES);
    assert.ok(chromaSpread(kept) > 3 * chromaSpread(flat), 'authored variation survives');
    kept.forEach((colour, i) => assert.ok(Math.abs(luma(colour) - luma(flat[i])) < 1e-3, 'value still follows the ramp'));
  });
});

test('crown indirect light falls monotonically with visibility; zero floors leave one attenuation', () => {
  const emission = visibility => luma(evaluate(treeFoliageSurfaceEmission(vec3(0.2, 0.3, 0.1), float(visibility)),
    { values: new Map([[normalWorld, [0, 0.2, 0.98]]]) }));
  let previous = -Infinity;
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const value = emission(v);
    assert.ok(value >= previous && Number.isFinite(value));
    previous = value;
  }
  setFoliageVisualOverride({ crownSkyFloor: 0, crownBounceFloor: 0 });
  try {
    assert.ok(Math.abs(emission(0.5) / emission(1) - 0.5 * evaluateCoreTempRatio()) < 1e-6);
  } finally {
    setFoliageVisualOverride(null);
  }
  function evaluateCoreTempRatio() {
    // The cool core tint is a hue cue, not an attenuation: at v = 0.5 it keeps this share of luminance.
    const tint = [0.86, 0.96, 1.02].map(c => (c + 1) / 2);
    return luma([0.2 * tint[0], 0.3 * tint[1], 0.1 * tint[2]]) / luma([0.2, 0.3, 0.1]);
  }
});

test('leaf shadow transmittance softens only the shadow map and composes with cloud shadow in either order', () => {
  const cloud = material => {
    const previous = material.receivedShadowNode;
    material.receivedShadowNode = shadow => (previous ? previous(shadow) : shadow).mul(float(0.5));
  };
  const shadowed = (order, tau) => withCalibration({ leafShadowTransmittance: tau }, () => {
    const material = new (foliageMaterialClass(THREE.MeshLambertNodeMaterial))();
    for (const step of order) step(material);
    return evaluate(material.receivedShadowNode(float(0)));
  });
  for (const order of [[applyLeafShadowTransmittance, cloud], [cloud, applyLeafShadowTransmittance]]) {
    assert.equal(shadowed(order, 0), 0, 'τ = 0 is the plain shadow');
    assert.ok(Math.abs(shadowed(order, 0.2) - 0.1) < 1e-9, 'cloud-blocked sun never leaks');
  }
  const material = new (foliageMaterialClass(THREE.MeshLambertNodeMaterial))();
  applyLeafShadowTransmittance(material);
  const once = material.receivedShadowNode;
  applyLeafShadowTransmittance(material);
  assert.equal(material.receivedShadowNode, once, 'idempotent');
  assert.equal(material.clone().receivedShadowNode, once, 'LOD clones keep it');
});

test('the A01-A11 sweep is deterministic: each experiment names only valid keys and A11 is labelled provisional', () => {
  assert.deepEqual(sweep.variants.map(variant => variant.id.slice(0, 3)),
    ['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09', 'a10', 'a11']);
  assert.equal(sweep.lighting.weather, 'off');
  assert.equal(sweep.animationSeconds, 0);
  assert.ok(Object.keys(A11).length > 5);
  assert.match(readFileSync(new URL('config/qa/foliage-lighting-sweep.yaml', root), 'utf8'), /Provisional/);
});

test('impostor signatures ignore live lighting keys and change only for baked albedo keys', async () => {
  const { treeImpostorBakeConfiguration } = await import('../src/editor/stylized/impostor/TreeImpostorManifest.js');
  const signature = calibration => JSON.stringify(treeImpostorBakeConfiguration({
    ...stylized, trees: { ...stylized.trees, foliageCalibration: calibration },
  }));
  const before = JSON.stringify(treeImpostorBakeConfiguration({ ...stylized, trees: { ...stylized.trees, foliageCalibration: undefined } }));
  assert.equal(signature(BASELINE_FOLIAGE_CALIBRATION), before, 'atlases baked before the calibration stay valid');
  assert.equal(signature({ ...BASELINE_FOLIAGE_CALIBRATION, interiorSunFloor: 0.8, leafShadowTransmittance: 0.2 }), before);
  assert.notEqual(signature({ ...BASELINE_FOLIAGE_CALIBRATION, canopyPigment: 0.3 }), before, 'a baked albedo change needs a rebake');
});

test('crowns and understory compile, and the shadow hook generates WGSL and GLSL for scalar and colour shadows', async () => {
  const { buildShader, shaderTestRenderer } = await import('../test/helpers/buildShader.js');
  const { createStylizedLeafMaterial } = await import('../src/editor/stylized/StylizedTreeMaterials.js');
  const { createBushProxyMaterial } = await import('../src/editor/stylized/BushRenderAssets.js');
  const { uniform } = await import('three/tsl');
  const geometry = new THREE.PlaneGeometry(1, 1, 2, 2);
  const leaf = createStylizedLeafMaterial({ config: stylized, time: uniform(0), geometry,
    bounds: { minY: -1, maxY: 1 }, canopyBounds: { min: [-1, -1, -1], max: [1, 1, 1] }, species: 'broadleaf' });
  const bush = createBushProxyMaterial(new THREE.MeshBasicMaterial({ color: '#448822' }), {
    config: {}, minimumHeight: 0, maximumHeight: 1, bounds: { min: [-1, 0, -1], max: [1, 1, 1] } });
  for (const forceWebGL of [false, true]) {
    for (const material of [leaf, bush]) {
      assert.ok(material.userData.leafShadowTransmittance);
      buildShader(new THREE.InstancedMesh(geometry, material, 1), shaderTestRenderer({ forceWebGL }));
    }
    // A device-less build skips the shadow map, so the hook's own graph is built directly.
    for (const shadow of [float(0.3), vec3(0.2, 0.3, 0.4)]) {
      const probe = new THREE.MeshBasicNodeMaterial();
      probe.colorNode = vec3(leaf.receivedShadowNode(shadow));
      buildShader(new THREE.Mesh(geometry, probe), shaderTestRenderer({ forceWebGL }));
    }
  }
});

test('shrubs take the crown tone as hue, bounded in value, and not at weight 0', async () => {
  const { shadeUnderstoryVolume } = await import('../src/editor/stylized/forest/authoredCrownShade.js');
  const leaf = [0.18, 0.32, 0.12];
  const shade = (normalizedHeight, visibility, weight) => evaluate(shadeUnderstoryVolume(vec3(...leaf), {
    normalizedHeight: float(normalizedHeight), visibility: float(visibility), weight,
  }));
  withCalibration({ crownHeightGrade: 2.5, shrubVolumeGrade: 1 }, () => {
    const base = shade(0, 1, 0.8), top = shade(1, 1, 0.8), core = shade(0.5, 0, 0.8), open = shade(0.5, 1, 0.8);
    // Cool base, warm top: red/blue rises with height.
    assert.ok(top[0] / top[2] > base[0] / base[2] * 1.15);
    // Value stays near the leaf's own: the light paths already darken base and interior.
    for (const c of [base, top, core]) assert.ok(Math.abs(luma(c) / luma(leaf) - 1) < 0.12, String(c));
    // The interior is cooler than the lit shell at the same height.
    assert.ok(core[2] / core[0] > open[2] / open[0]);
    assert.deepEqual(shade(0, 0, 0), leaf.map(v => evaluate(float(v))));
  });
  withCalibration({ shrubVolumeGrade: 0 }, () => {
    shade(0, 0, 0.8).forEach((v, i) => assert.ok(Math.abs(v - leaf[i]) < 1e-6));
  });
});
