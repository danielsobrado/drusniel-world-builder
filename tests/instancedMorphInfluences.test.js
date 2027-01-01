import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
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

test('three feeds the wing weights of a draw of any count from its morph texture', () => {
  for (const count of [0, 1, 4]) {
    const mesh = createMorphedInstances(count);
    assert.doesNotThrow(() => drawOnce(mesh));
    assert.equal(mesh.morphTargetInfluences, undefined);
  }
});

test('scene warmup builds live and empty morph draws', () => {
  const scene = new THREE.Scene();
  const live = createMorphedInstances(4);
  const empty = createMorphedInstances(0);
  scene.add(live, empty);
  withSceneWarmup(scene, () => {
    for (const mesh of [live, empty]) assert.doesNotThrow(() => drawOnce(mesh));
  });
  assert.equal(empty.count, 0);
});
