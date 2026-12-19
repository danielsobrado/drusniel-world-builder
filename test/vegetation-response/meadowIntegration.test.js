import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import * as THREE from 'three/webgpu';
import { float, uniform } from 'three/tsl';
import { buildShader, shaderTestRenderer } from '../helpers/buildShader.js';
import { evaluateShaderNode } from '../helpers/evaluateShaderNode.js';
import { sharedSceneOutputs } from '../../src/render/postprocessing/PostProcessingGraph.js';
import { assignBushFoliageMaterialData, assignMaterialData } from '../../src/render/postprocessing/PostProcessingMaterialData.js';
import { configureVegetationResponse, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { applyFoliageReactiveResponse, publicationReactive } from '../../src/editor/stylized/forest/foliageReactive.js';
import { createStylizedFlowerMaterial, flowerWindPadding } from '../../src/editor/stylized/StylizedFlowerMaterial.js';
import { createFlowerClumpGeometry } from '../../src/editor/stylized/StylizedFlowerGeometry.js';
import { createMeadowCardMaterial } from '../../src/editor/stylized/meadow/meadowCardMaterial.js';
import { createMeadowBladeMaterial } from '../../src/editor/stylized/meadow/meadowBladeMaterial.js';
import { createMeadowTemplate } from '../../src/editor/stylized/meadow/meadowGrassGeometry.js';
import { createMeadowUniforms } from '../../src/editor/stylized/meadow/meadowUniforms.js';
import { resolveMeadowGrassConfig } from '../../src/editor/stylized/meadow/meadowGrassConfig.js';
import { GrassTuning } from '../../src/editor/stylized/GrassTuning.js';

const config = load(readFileSync('editor.config.yaml', 'utf8')).stylizedSurface;
const enable = features => configureVegetationResponse({ enabled: true, features });

function compile(geometry, material, forceWebGL) {
  const renderer = shaderTestRenderer({ forceWebGL });
  const sceneOutputs = sharedSceneOutputs();
  const names = Object.keys(sceneOutputs.outputNodes);
  const target = new THREE.RenderTarget(64, 64, { count: names.length });
  names.forEach((name, i) => { target.textures[i].name = name; });
  renderer.setRenderTarget(target);
  renderer.setMRT(sceneOutputs);
  renderer.shadowMap.enabled = true;
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  const shader = buildShader(mesh, renderer, sun);
  assert.doesNotMatch(shader.vertexShader, /\b(?:NaN|undefined)\b/);
  target.dispose();
  return shader;
}

test('flowers use canonical shelter and conservative wind bounds only under V06', t => {
  t.after(() => configureVegetationResponse());
  const tex = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  const create = () => createStylizedFlowerMaterial({
    textures: { mask: tex, zones: tex, shade: tex }, surfaceMaskTexture: tex,
    chunkCenter: uniform(new THREE.Vector2(100000, -40000)), chunkWorldSize: 128, time: uniform(0), config,
  });
  enable({});
  create();
  assert.equal(flowerWindPadding(config), 1);
  assert.deepEqual(vegetationResponseState().consumers, {});
  enable({ V06: true });
  const mat = create();
  assert.deepEqual(vegetationResponseState().consumers.V06, ['flower']);
  assert.ok(flowerWindPadding(config) > 1);
  for (const gl of [false, true]) compile(createFlowerClumpGeometry(2), mat, gl);
});

test('blades and cards generate shadowed WGSL and GLSL with the production MRT and combined response', t => {
  t.after(() => configureVegetationResponse());
  enable(Object.fromEntries(Object.keys(config.vegetationResponse.features).map(key => [key, true])));
  const settings = resolveMeadowGrassConfig(config.grass.meadow);
  const uniforms = createMeadowUniforms(settings);
  const tuning = new GrassTuning(config).uniforms;
  for (const cards of [false, true]) {
    const atlas = new THREE.DataTexture(new Uint8Array(16), 2, 2);
    const mat = cards ? createMeadowCardMaterial({ uniforms, tuning, config, atlas })
      : createMeadowBladeMaterial({ uniforms, tuning, config, bandCount: 3, handoff: true, tileSize: settings.tileSize });
    assert.ok(mat.mrtNode.outputNodes.material);
    const geometry = createMeadowTemplate({ detail: cards ? 1 : 3, count: 4, tileSize: 8, cards });
    geometry.setAttribute('instanceTile', new THREE.InstancedBufferAttribute(new Float32Array(16), 4));
    for (const gl of [false, true]) compile(geometry, mat, gl);
  }
  const state = vegetationResponseState();
  assert.deepEqual(state.consumers.V06, ['meadowBlade', 'meadowCard']);
  assert.deepEqual(state.consumers.V09, ['grass']);
});

test('publication only boosts arriving ranks and numeric mask matches never imply a foliage family', t => {
  t.after(() => configureVegetationResponse());
  enable({ V09: true });
  const sample = value => evaluateShaderNode(publicationReactive(float(0.6), float(value)));
  assert.equal(sample(0), config.vegetationResponse.history.maxReactive);
  assert.equal(sample(1), 0.6);
  assert.ok(sample(0.5) < sample(0) && sample(0.5) > sample(1));
  const mat = new THREE.MeshStandardNodeMaterial();
  assert.throws(() => applyFoliageReactiveResponse(assignBushFoliageMaterialData(mat), 'crown'), /category/);
  assert.throws(() => applyFoliageReactiveResponse(assignMaterialData(mat, { reactive: 0.65 }), 'grass'), /category/);
});
