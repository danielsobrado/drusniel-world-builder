import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { float, positionGeometry } from 'three/tsl';
import { buildShader, shaderTestRenderer } from '../test/helpers/buildShader.js';
import { evaluateShaderNode } from '../test/helpers/evaluateShaderNode.js';
import { cloneBushMaterial } from '../src/editor/stylized/BushRenderAssets.js';
import { growthTint, shrubNormal, understorySettings } from '../src/editor/stylized/forest/UnderstorySurface.js';
import { createDitheredMaterial } from '../src/editor/stylized/lod/StylizedDitheredMaterial.js';

const bounds = { min: [-1, 0, -1], max: [1, 1, 1] };

test('only exposed green growth warms toward the tips', () => {
  const tint = (y, visibility, leaf) => evaluateShaderNode(growthTint(float(y), float(visibility), float(leaf), 0.6));
  const root = tint(0, 1, 1), tip = tint(1, 1, 1);
  assert.ok(root[2] > root[0] && tip[0] > tip[2] && tip[1] > root[1]);
  assert.deepEqual(tint(1, 0, 1), root);
  assert.deepEqual(tint(1, 1, 0), [1, 1, 1]);
  for (const key of ['newGrowth', 'softness', 'skyLift']) {
    assert.equal(understorySettings({ understory: { [key]: 0 } })[key], 0);
    for (const value of [-0.1, 1.1, NaN, '0.5']) {
      assert.throws(() => understorySettings({ understory: { [key]: value } }), RangeError);
    }
  }
});

test('shrub flanks rise continuously toward the sky, including low leaves and the centre', () => {
  const normal = shrubNormal(bounds, positionGeometry.y);
  const at = (x, y) => evaluateShaderNode(normal, { values: new Map([[positionGeometry, [x, y, 0]]]) });
  const base = at(1, 0);
  assert.ok(base[0] > 0 && base[1] > 0 && base[1] < at(1, 1)[1]);
  assert.ok(at(-1, 0.5)[0] < 0);
  assert.deepEqual(at(0, 0), [0, 1, 0]);
});

test('wind, terrain, biome and untinted air survive cloning for both renderer backends', () => {
  const source = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), alphaTest: 0.45 });
  const material = cloneBushMaterial(source, { config: { wind: {} }, height: 1, bounds, biomeLook: true });
  const clone = createDitheredMaterial(material);
  assert.ok(material.foliageAtmosphereNode);
  assert.equal(clone.foliageAtmosphereNode, material.foliageAtmosphereNode);
  assert.equal(clone.emissiveNode.bNode, material.foliageAtmosphereNode);
  const geometry = new THREE.BoxGeometry();
  for (const [name, size] of [['instancePlantRoot', 3], ['instanceDither', 3], ['instanceBiomeLook', 4]]) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(size), size));
  }
  const mesh = new THREE.InstancedMesh(geometry, clone, 1);
  for (const forceWebGL of [true, false]) {
    const { vertexShader, fragmentShader } = buildShader(mesh, shaderTestRenderer({ forceWebGL }));
    assert.match(vertexShader, /plantMotionNormal/);
    assert.match(fragmentShader, /crownInteriorVisibility/);
  }
  for (const asset of [source.map, source, material, clone, geometry, mesh]) asset.dispose();
});

test('wind-driven procedural plants retain their vein relief and terrain contact', async () => {
  const { createBiomeUnderstoryPrototypeStepper } = await import('../src/editor/stylized/flora/biomeUnderstoryPrototypes.js');
  const stepper = createBiomeUnderstoryPrototypeStepper({ wind: {} });
  while (stepper.remaining) {
    const [plant] = stepper.step(0);
    const [{ geometry, material, kind }] = plant.parts;
    if (kind !== 'leaf') {
      geometry.dispose();
      material.dispose();
      continue;
    }
    const clone = createDitheredMaterial(material);
    const mesh = new THREE.InstancedMesh(geometry, clone, 1);
    for (const [name, size] of [['instancePlantRoot', 3], ['instanceDither', 3], ['instanceBiomeLook', 4]]) {
      geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(size), size));
    }
    const { fragmentShader } = buildShader(mesh);
    assert.match(fragmentShader, /plantMotionNormal/);
    assert.match(fragmentShader, /dpdx\(/);
    assert.match(fragmentShader, /biomeFloraWscGeo/);
    for (const asset of [geometry, material, clone, mesh]) asset.dispose();
    return;
  }
  assert.fail('Missing living procedural plant');
});
