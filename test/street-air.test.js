import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { resolveWalkingView } from '../src/config/WalkingViewConfig.js';
import { AIR_LAMPS, StreetAir, lampsInAir, streetAirNode } from '../src/editor/stylized/air/streetAir.js';
import { LANTERN_FLAMES, settlementLamps } from '../src/editor/world/settlements/view/SettlementLamps.js';
import { disposeModelParts } from '../src/editor/assets/modelParts.js';
import { createProceduralMedievalParts } from '../src/editor/workshop/ProceduralMedievalGenerator.js';
import { buildingEntry } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { buildShader } from './helpers/buildShader.js';

const source = () => yaml.load(readFileSync(new URL('../config/walking-view.yaml', import.meta.url), 'utf8'));
const settings = resolveWalkingView(source()).streetAir;
const row = (count, gap = 5) => Array.from({ length: count }, (_, index) => ({ x: (index + 1) * gap, y: 0, z: 0 }));
const state = (over = {}) => ({
  camera: new THREE.PerspectiveCamera(), timestamp: 0, origin: { x: 0, z: 0 }, walking: true, dusk: 1, ground: -1.7,
  fog: new THREE.Color('#808080'), lamps: () => row(3), ...over,
});

test('the evening air generates for WebGPU, and a wrong colour is refused by name', () => {
  const scenePass = pass(new THREE.Scene(), new THREE.PerspectiveCamera());
  const material = new THREE.NodeMaterial();
  material.fragmentNode = streetAirNode({
    colour: scenePass.getTextureNode('output').rgb, depth: scenePass.getTextureNode('depth'), air: new StreetAir(settings).uniforms, settings,
  });
  assert.match(buildShader(new THREE.Mesh(new THREE.PlaneGeometry(), material)).fragmentShader, /textureDimensions/);
  const wrong = source();
  wrong.streetAir.lamp.colour = 'orange';
  assert.throws(() => resolveWalkingView(wrong), /streetAir\.lamp\.colour/);
});

test('the nearest lamps are shown, and the last fades out before another takes its place', () => {
  const eye = { x: 0, y: 0, z: 0 };
  const few = lampsInAir(row(3), eye, 100), many = lampsInAir(row(AIR_LAMPS + 6).reverse(), eye, 1000);
  assert.ok(few.every(({ strength }) => strength === 1));
  assert.equal(many.length, AIR_LAMPS);
  assert.equal(many[0].lamp.x, 5);
  const handover = lampsInAir([...row(AIR_LAMPS - 1, 0.1), { x: 50, y: 0, z: 0 }, { x: 50.001, y: 0, z: 0 }], eye, 1000);
  assert.ok(handover.at(-1).strength < 0.001);
  assert.equal(lampsInAir(row(3), eye, 4).length, 0);
});

test('the air is clear by day and outside the walk, and lamps stay where they are in the world', () => {
  const air = new StreetAir(settings), { lampCount, lamps, mistDensity } = air.uniforms;
  air.update(state({ origin: { x: 2, z: 0 } }));
  assert.equal(lampCount.value, 3);
  assert.equal(lamps.array[0].x, 3);
  assert.ok(mistDensity.value > 0);
  air.update(state({ stillness: 0 }));
  assert.equal(mistDensity.value, 0);
  for (const off of [{ dusk: 0 }, { walking: false }]) {
    air.update(state(off));
    assert.equal(lampCount.value + mistDensity.value, 0);
  }
});

test('mist lies on level ground and in hollows, and not where the ground falls away', () => {
  const density = (heightAt) => {
    const air = new StreetAir(settings);
    air.update(state({ heightAt }));
    return air.uniforms.mistDensity.value;
  };
  const { mist } = settings, slope = mist.dropMeters / mist.ringMeters * 2;
  const level = density(() => -1.7);
  assert.ok(level > 0);
  assert.equal(density((x, z) => -1.7 + Math.hypot(x, z) * slope), level);
  assert.equal(density((x) => -1.7 - x * slope), 0);
});

test('a lantern burns where its glass is, whichever way it is turned', () => {
  for (const [variant, flame] of LANTERN_FLAMES.entries()) {
    const { variant: shape, width, height } = buildingEntry('lantern', variant);
    const parts = createProceduralMedievalParts({ archetype: 'prop', variant: shape, width, height, detail: 1 });
    const glow = parts.find(({ material }) => material.userData.workshopSlot === 'glow').geometry;
    glow.computeBoundingBox();
    const { x, y, z } = glow.boundingBox.getCenter(new THREE.Vector3());
    assert.ok(Math.hypot(flame.out - x, flame.up - y, z) < 0.05, `${shape}: ${x}, ${y}, ${z}`);
    disposeModelParts(parts);
  }
  const [turned] = settlementLamps([{ kind: 'bench' }, { kind: 'lantern', variant: 0, x: 1, y: 2, z: 3, rotationY: Math.PI / 2, scale: 1 }]);
  assert.ok(Math.abs(turned.x - 1) < 1e-9 && Math.abs(turned.z - (3 - LANTERN_FLAMES[0].out)) < 1e-9);
});
