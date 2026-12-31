import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { pass, uniform } from 'three/tsl';
import { resolveWalkingView } from '../src/config/WalkingViewConfig.js';
import { applyBiomeLooks } from '../src/editor/biomes/applyBiomeLooks.js';
import { createTerrainMaterialBakeConfig } from '../src/editor/materials/TerrainMaterialBakeConfig.js';
import { FULL_TERRAIN_FEATURES } from '../src/editor/materials/TerrainRegionalFeatures.js';
import { configureCharacterOcclusion } from '../src/editor/character/CharacterOcclusion.js';
import { createDitheredMaterial } from '../src/editor/stylized/lod/StylizedDitheredMaterial.js';
import {
  RestingEye, backgroundBlurReference, createFocusUniforms, createSoftBackground, discPoints,
} from '../src/editor/stylized/softBackground.js';
import { createTerrainMaterial } from '../src/editor/terrainMaterial.js';
import { resolveEnvironmentalFieldConfig } from '../src/editor/world/EnvironmentalFieldConfig.js';
import { loadBiomeLooks } from '../tests/helpers/biomeLooks.js';
import { buildShader } from './helpers/buildShader.js';

const load = (path) => yaml.load(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const source = () => load('config/walking-view.yaml');

test('every part is on, and each has its own switch', () => {
  assert.ok(Object.values(resolveWalkingView(source())).every(Boolean));
  for (const part of ['groundRelief', 'softBackground', 'treeHiding']) {
    const view = resolveWalkingView(source(), `?${part}=0`);
    assert.deepEqual(Object.keys(view).filter((key) => !view[key]), [part]);
  }
  const off = source();
  off.softBackground.enabled = false;
  assert.equal(resolveWalkingView(off).softBackground, null);
  assert.ok(resolveWalkingView(off, '?softBackground=1').softBackground);
});

test('a setting out of its range is refused by name', () => {
  const steps = source(), order = source();
  steps.groundRelief.steps = 10.5;
  assert.throws(() => resolveWalkingView(steps), /groundRelief\.steps/);
  order.groundRelief.farMeters = order.groundRelief.nearMeters;
  assert.throws(() => resolveWalkingView(order), /farMeters/);
});

function terrainShader(walkingView) {
  const editor = load('editor.config.yaml'), bake = load('config/terrain-material-bake.yaml');
  applyBiomeLooks(editor, bake, loadBiomeLooks());
  Object.assign(editor.stylizedSurface, {
    environment: resolveEnvironmentalFieldConfig(load('config/environmental-fields.yaml'), ''),
    materialBake: createTerrainMaterialBakeConfig(bake), walkingView,
  });
  const map = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const material = createTerrainMaterial({
    tileTexture: map(), heightTexture: map(), surfaceMaskTexture: map(), forestFloorTexture: map(),
    chunkCenter: uniform(new THREE.Vector2()), chunkWorldSize: 64, width: 32,
    stylizedConfig: editor.stylizedSurface, regionalFeatures: FULL_TERRAIN_FEATURES,
  });
  const shader = buildShader(new THREE.Mesh(new THREE.PlaneGeometry(), material)).fragmentShader;
  material.dispose();
  return shader;
}

test('ground relief generates without another texture, sampler or varying, and none of it is built when off', () => {
  const count = (shader, pattern) => shader.match(pattern)?.length ?? 0;
  const on = terrainShader(resolveWalkingView(source())), off = terrainShader(resolveWalkingView(source(), '?groundRelief=0'));
  assert.match(on, /groundReliefSlopes/);
  assert.doesNotMatch(off, /groundReliefSlopes/);
  for (const pattern of [/: sampler/g, /: texture_/g, /@location/g]) assert.equal(count(on, pattern), count(off, pattern));
});

test('the soft background generates and reads the frame at a fixed level', () => {
  const scenePass = pass(new THREE.Scene(), new THREE.PerspectiveCamera());
  const soft = createSoftBackground({
    beauty: scenePass.getTextureNode('output'), depth: scenePass.getTextureNode('depth'),
    focus: createFocusUniforms(), settings: resolveWalkingView(source()).softBackground,
  });
  const material = new THREE.NodeMaterial();
  material.fragmentNode = soft.colour;
  assert.ok(buildShader(new THREE.Mesh(new THREE.PlaneGeometry(), material)).fragmentShader);
  soft.dispose();
});

test('nothing nearer than the eye rests on softens, and the taps fill the disc', () => {
  const { nearestMeters, fullAt, taps } = resolveWalkingView(source()).softBackground;
  assert.equal(backgroundBlurReference(nearestMeters, nearestMeters, fullAt), 0);
  assert.equal(backgroundBlurReference(nearestMeters * fullAt, nearestMeters, fullAt), 1);
  assert.ok(discPoints(taps).every(([x, y]) => Math.hypot(x, y) <= 1));
});

test('the eye settles on the ground ahead, never nearer than allowed, and rests outside the walk', () => {
  const settings = resolveWalkingView(source()).softBackground, camera = new THREE.PerspectiveCamera();
  let ahead = 5, looks = 0;
  const eye = new RestingEye(settings, () => { looks += 1; return ahead; });
  eye.update(camera, 0, true);
  assert.equal(eye.uniforms.distance.value, settings.nearestMeters);
  assert.equal(eye.uniforms.strength.value, 1);
  eye.update(camera, settings.lookMs / 2, true);
  assert.equal(looks, 1);
  ahead = 80;
  eye.update(camera, settings.lookMs, true);
  assert.ok(eye.uniforms.distance.value > settings.nearestMeters && eye.uniforms.distance.value < ahead);
  ahead = null;
  for (let time = 1000; time < 20000; time += 100) eye.update(camera, time, true);
  assert.ok(eye.uniforms.strength.value < 0.01, 'a view of the sky is sharp');
  eye.update(camera, 20000, false);
  assert.equal(eye.uniforms.strength.value, 0);
});

test('trunks and leaves open before the player while the shadow of a trunk stays whole', (t) => {
  t.after(() => configureCharacterOcclusion(null));
  const part = (kind) => createDitheredMaterial(new THREE.MeshLambertNodeMaterial(), { kind });
  configureCharacterOcclusion(null);
  assert.ok(!part('trunk').maskNode);
  configureCharacterOcclusion(resolveWalkingView(source()).treeHiding);
  const trunk = part('trunk');
  assert.ok(trunk.maskNode && trunk.maskShadowNode && trunk.maskShadowNode !== trunk.maskNode);
  assert.ok(part('leaf').maskNode);
});
