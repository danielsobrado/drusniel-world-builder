import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import yaml from 'js-yaml';
import { float, normalView, normalWorld, positionViewDirection, vec2, vec3 } from 'three/tsl';
import {
  balanceCrownLight, configureCrownLighting, crownAtlasNormal, crownSkyGain, crownSkyWeight,
} from '../src/editor/stylized/forest/crownLighting.js';
import { foliageWrapDiffuseResponse } from '../src/editor/stylized/forest/FoliageNodeMaterial.js';
import { resolveTreeFoliageSettings } from '../src/editor/stylized/forest/treeSurfaceSettings.js';
import { treeImpostorBakeConfiguration } from '../src/editor/stylized/impostor/TreeImpostorManifest.js';
import { evaluateShaderNode as evaluate } from './helpers/evaluateShaderNode.js';

const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
beforeEach(() => configureCrownLighting(config.crownLighting));
afterEach(() => configureCrownLighting());

test('live lighting is validated atomically and leaves the atlas bake recipe unchanged', () => {
  const values = new Map([[normalWorld, [0, 1, 0]]]);
  const gain = crownSkyGain();
  for (const invalid of [null, [], { wrap: NaN }, { rim: -1 }, { skyGradient: 0, typo: 1 }, { atlasSoftness: 2 }]) {
    assert.throws(() => configureCrownLighting(invalid), /crownLighting/);
    assert.equal(evaluate(gain, { values }), 1 + config.crownLighting.skyGradient);
  }
  values.set(normalWorld, [0, -1, 0]);
  assert.equal(evaluate(gain, { values }), 1 - config.crownLighting.skyGradient);
  assert.deepEqual(treeImpostorBakeConfiguration(config), treeImpostorBakeConfiguration({ ...config, crownLighting: {} }));
});

test('exposed leaf edges pick up sky light while bark, snow, inner leaves and downward views do not', () => {
  const values = new Map([[normalWorld, [0, 1, 0]], [normalView, [0, 1, 0]], [positionViewDirection, [0, 0, 1]]]);
  const weight = (visibility = 1, snow = 0, mask = 1, elevation = 0.6) =>
    evaluate(crownSkyWeight(float(visibility), float(snow), float(mask), float(elevation)), { values });
  assert.equal(weight(), config.crownLighting.skyScatter);
  assert.ok(weight(1, 0, 1, 0) > 0 && weight(1, 0, 1, 0) < weight());
  assert.equal(weight(0.5), 0);
  assert.equal(weight(1, 1), 0);
  assert.equal(weight(1, 0, 0), 0);
  assert.equal(weight(1, 0, 1, -0.5), 0);
  values.set(normalView, [0, 0, 1]);
  assert.equal(weight(), 0);
});

test('the configured diffuse response rises from grazing to face-on across both crown families', () => {
  for (const family of ['broadleaf', 'conifer']) {
    const settings = resolveTreeFoliageSettings(config.trees, family);
    const material = {
      foliageThicknessNode: float(settings.thickness),
      foliageWrapDiffuseNode: float(settings.wrapDiffuse),
      foliageTransmissionNode: float(settings.transmission),
      foliageRimGlowNode: float(settings.rimGlow),
    };
    const bark = { ...material };
    balanceCrownLight(bark, float(0));
    assert.equal(evaluate(bark.foliageWrapDiffuseNode), 0);
    assert.equal(evaluate(bark.foliageRimGlowNode), 0);
    balanceCrownLight(material);
    const reflected = 1 - evaluate(material.foliageTransmissionNode) * config.trees.foliageCalibration.leafTransmission;
    let previous = 0;
    for (let i = 0; i <= 16; i++) {
      const cosine = i / 16;
      const light = vec3(Math.sqrt(1 - cosine ** 2), 0, cosine);
      const wrap = evaluate(foliageWrapDiffuseResponse(vec3(0, 0, 1), light, material.foliageWrapDiffuseNode));
      // Upper bound on the wrap channel before the transmission tint.
      const diffuse = cosine * reflected / Math.PI + wrap * 0.68;
      assert.ok(diffuse > previous, `${family} diffuse reversed at ${cosine}`);
      previous = diffuse;
    }
  }
});

test('opposing atlas normals agree on leaves, preserve bark and stay finite when views cancel', () => {
  for (const conifer of [false, true]) for (const overhead of [0, 0.5, 1]) {
    const project = (normal, mask = 1) => evaluate(crownAtlasNormal(
      vec3(...normal), vec2(0.7, 0.8), float(mask), conifer, float(overhead),
    ));
    const front = [0.2, 0.5, 0.8], back = front.map(v => -v);
    assert.deepEqual(project(back, 0), back);
    assert.deepEqual(project(front), project(back));
    for (const softness of [0, 1]) {
      configureCrownLighting({ atlasSoftness: softness });
      const cancelled = project([0, 0, 0]);
      assert.ok(cancelled.every(Number.isFinite) && cancelled[2] > 0);
    }
    configureCrownLighting(config.crownLighting);
  }
});
