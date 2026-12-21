import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { prepareInstancedMorphInfluences } from '../src/render/preparation/instancedMorphInfluences.js';
import { withSceneWarmup } from '../src/render/preparation/SceneWarmup.js';
import { buildNodeMaterial, runObjectEvents } from '../test/helpers/nodeMaterialBuild.js';

function createMorphedInstances(count) {
  const flat = () => new THREE.Float32BufferAttribute(new Array(27).fill(0), 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', flat());
  geometry.morphAttributes.position = [flat(), flat()];
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicNodeMaterial(), 10);
  mesh.setMorphAt(0, { morphTargetInfluences: [0, 0] });
  mesh.count = count;
  return mesh;
}

function drawOnce(mesh) {
  runObjectEvents(buildNodeMaterial(mesh), mesh);
}

test('three builds an unset influence uniform for a multi-instance draw given influences', () => {
  // The native perf crash: preparation gave the mesh influences, then its first
  // build ran at count > 1, which reads the morph texture instead.
  const mesh = createMorphedInstances(4);
  mesh.morphTargetInfluences = [0, 0];
  assert.throws(() => drawOnce(mesh), /Cannot set properties of null/);
});

test('a multi-instance morph draw keeps reading its morph texture', () => {
  const mesh = createMorphedInstances(4);
  assert.equal(prepareInstancedMorphInfluences(mesh), false);
  assert.equal(mesh.morphTargetInfluences, undefined);
  assert.doesNotThrow(() => drawOnce(mesh));
});

test('a single-instance morph draw gets the influences its uniform reads', () => {
  const mesh = createMorphedInstances(1);
  assert.throws(() => drawOnce(createMorphedInstances(1)), /element/);
  assert.equal(prepareInstancedMorphInfluences(mesh), true);
  assert.deepEqual(mesh.morphTargetInfluences, [0, 0]);
  assert.doesNotThrow(() => drawOnce(mesh));
});

test('scene warmup gives influences only to the morph draws it builds', () => {
  const scene = new THREE.Scene();
  const live = createMorphedInstances(4);
  const empty = createMorphedInstances(0);
  const skipped = createMorphedInstances(0);
  skipped.visible = false; // a hidden draw this warmup does not reveal
  scene.add(live, empty, skipped);
  const builtDuringWarmup = [];
  withSceneWarmup(scene, () => {
    for (const mesh of [live, empty, skipped]) {
      if (mesh.visible) builtDuringWarmup.push(mesh);
      if (mesh.visible) assert.doesNotThrow(() => drawOnce(mesh));
    }
  }, { only: object => object !== skipped });
  assert.ok(builtDuringWarmup.length === 2 && !builtDuringWarmup.includes(skipped));
  assert.equal(live.morphTargetInfluences, undefined);
  assert.deepEqual(empty.morphTargetInfluences, [0, 0]);
  assert.equal(skipped.morphTargetInfluences, undefined);
  assert.equal(empty.count, 0);
});
