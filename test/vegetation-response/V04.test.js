import assert from 'node:assert/strict';
import test from 'node:test';
import { float, vec3 } from 'three/tsl';
import { evaluateShaderNode as evaluate } from '../helpers/evaluateShaderNode.js';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import {
  atlasOverlapNodes, atlasNormalShare, handoffNormalWeights, applyDistanceNormals, blendFoliageNormalCpu, distanceNormalWeightsCpu, softenedWeightsCpu,
} from '../../src/editor/stylized/forest/distanceNormals.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const normals = DEFAULT_VEGETATION_RESPONSE_SETTINGS.normals;
const close = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) <= eps);
const unit = v => Math.abs(Math.hypot(...v) - 1) < 1e-4;

test('rows: exact at near/mid/far, clamped beyond, monotone toward the crown, sums of 1', () => {
  assert.ok(close(distanceNormalWeightsCpu(normals, 0), normals.near));
  assert.ok(close(distanceNormalWeightsCpu(normals, normals.nearMetres), normals.near));
  assert.ok(close(distanceNormalWeightsCpu(normals, normals.midMetres), normals.mid));
  assert.ok(close(distanceNormalWeightsCpu(normals, normals.farMetres), normals.far));
  assert.ok(close(distanceNormalWeightsCpu(normals, 1e6), normals.far));
  let previous = -1;
  for (let d = 0; d <= 60; d += 0.5) {
    const w = distanceNormalWeightsCpu(normals, d);
    assert.ok(Math.abs(w[0] + w[1] + w[2] - 1) < 1e-9, `sum at ${d}`);
    assert.ok(w[2] >= previous - 1e-12, `crown weight falls at ${d}`);
    previous = w[2];
  }
});

test('softness scales cluster and crown once and returns the rest to the leaf', () => {
  assert.deepEqual(softenedWeightsCpu([0.25, 0.5, 0.25], 1), [0.25, 0.5, 0.25]);
  assert.deepEqual(softenedWeightsCpu([0.25, 0.5, 0.25], 0), [1, 0, 0]);
  const half = softenedWeightsCpu([0.2, 0.4, 0.4], 0.5);
  assert.ok(Math.abs(half.reduce((a, b) => a + b) - 1) < 1e-12);
});

test('unit normals under rotation, non-uniform scale and mirroring; zero sum falls back to the leaf', () => {
  const leaf = [0.3, 0.9, 0.1], cluster = [0.6, 0.7, -0.2], crown = [0, 1, 0];
  for (const d of [0, 10, 30, 80]) {
    const w = distanceNormalWeightsCpu(normals, d);
    const n = blendFoliageNormalCpu(leaf.map(x => x / Math.hypot(...leaf)), cluster.map(x => x / Math.hypot(...cluster)), crown, w, 0.8);
    assert.ok(unit(n) && n.every(Number.isFinite), `distance ${d}`);
    // Mirrored and scaled inputs (as a transform would deliver them after renormalising).
    const mirrored = blendFoliageNormalCpu([-leaf[0], leaf[1], leaf[2]].map(x => x / Math.hypot(...leaf)),
      [-cluster[0], cluster[1], cluster[2]].map(x => x / Math.hypot(...cluster)), crown, w, 0.8);
    assert.ok(Math.abs(mirrored[0] + n[0]) < 1e-9, 'mirror symmetric');
  }
  const fallback = blendFoliageNormalCpu([0, 0, 1], [0, 0, -1], [0, 0, 0], [0.5, 0.5, 0], 1);
  assert.deepEqual(fallback, [0, 0, 1], 'opposite components fall back to the authored leaf');
});

test('off: materials keep the original mix; V04: crowns and shrubs get an envelope once', () => {
  arm('off');
  const offMaterial = { foliageShapeNormalNode: vec3(0, 1, 0) };
  applyDistanceNormals(offMaterial, vec3(0, 1, 0), 'crown');
  assert.equal(offMaterial.foliageCrownNormalNode, undefined);
  assert.deepEqual(vegetationResponseState().consumers, {});

  arm('V04');
  const crown = vec3(0, 1, 0);
  const material = { foliageShapeNormalNode: vec3(0.3, 0.9, 0), foliageNormalBlendNode: float(0.8) };
  applyDistanceNormals(material, crown, 'crown');
  assert.equal(material.foliageCrownNormalNode, crown);
  applyDistanceNormals(material, vec3(1, 0, 0), 'crown');
  assert.equal(material.foliageCrownNormalNode, crown, 'never replaced');
  const bare = {};
  applyDistanceNormals(bare, crown, 'shrub');
  assert.equal(bare.foliageCrownNormalNode, undefined, 'no cluster normal, nothing to converge');
  assert.deepEqual(vegetationResponseState().consumers.V04, ['crown']);
  arm('off');
});

test('negative control: V03 alone adds no crown envelope', () => {
  arm('V03');
  const material = { foliageShapeNormalNode: vec3(0, 1, 0) };
  applyDistanceNormals(material, vec3(0, 1, 0), 'crown');
  assert.equal(material.foliageCrownNormalNode, undefined);
  arm('off');
});

test('only paired geometry converges on the card, in both directions, preserving snow', t => {
  arm('V04');
  t.after(() => arm('off'));
  const weights = vec3(...normals.far);
  for (const snow of [0, .35, 1]) for (const fade of [-1, -.4, 0, .4, 1]) {
    const paired = atlasOverlapNodes(float(-1 - snow), float(fade));
    const single = atlasOverlapNodes(float(snow), float(fade));
    assert.ok(Math.abs(evaluate(paired.snow) - snow) < 1e-6);
    assert.equal(evaluate(single.snow), snow);
    assert.equal(evaluate(single.progress), 0);
    const live = softenedWeightsCpu(normals.far, .7);
    const share = evaluate(atlasNormalShare(float(1)));
    assert.ok(Math.abs(share - normals.impostor[2] / (normals.impostor[1] + normals.impostor[2])) < 1e-6);
    const target = [0, 1 - share, share];
    const expected = live.map((value, i) => value * Math.abs(fade) + target[i] * (1 - Math.abs(fade)));
    assert.ok(close(evaluate(handoffNormalWeights(weights, float(.7), paired.progress)), expected, 1e-6));
  }
});

test('instancePivotWorld reads StorageInstancedBufferAttribute via storage, not vertex attribute', async () => {
  const THREE = await import('three/webgpu');
  const { instancePivotWorld } = await import('../../src/editor/stylized/forest/distanceNormals.js');
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 4);
  mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
  const node = instancePivotWorld(mesh);
  const seen = new Set();
  const types = [];
  const walk = v => {
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (v.isNode) types.push(v.constructor.name);
    for (const k of Object.keys(v)) if (k !== 'parents') walk(v[k]);
  };
  walk(node);
  assert.ok(types.includes('StorageBufferNode'), `expected StorageBufferNode, got ${types.join(', ')}`);
  assert.ok(!types.includes('BufferAttributeNode'), `must not bind storage matrix as vertex BufferAttributeNode`);
});
