import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updateParticleCamera } from '../src/editor/vfx/render/ParticleCameraState.js';

test('particle camera state refreshes the parent hierarchy once and matches world getters', () => {
  const parent = new THREE.Group();
  const camera = new THREE.PerspectiveCamera();
  parent.add(camera);
  camera.position.set(1, 2, 3);
  parent.position.set(12, -3, 5);
  parent.rotation.y = 0.8;
  const lighting = Object.fromEntries(['cameraRight', 'cameraUp', 'cameraPosition']
    .map(key => [key, { value: new THREE.Vector3() }]));
  const position = new THREE.Vector3(), forward = new THREE.Vector3();
  const original = camera.updateWorldMatrix.bind(camera);
  let updates = 0;
  camera.updateWorldMatrix = (...args) => { updates++; original(...args); };
  updateParticleCamera(camera, lighting, position, forward);
  assert.equal(updates, 1);
  assert.deepEqual(position.toArray(), camera.getWorldPosition(new THREE.Vector3()).toArray());
  assert.deepEqual(forward.toArray(), camera.getWorldDirection(new THREE.Vector3()).toArray());
  assert.deepEqual(lighting.cameraPosition.value.toArray(), position.toArray());
  const e = camera.matrixWorld.elements;
  assert.deepEqual(lighting.cameraRight.value.toArray(), new THREE.Vector3(e[0], e[1], e[2]).normalize().toArray());
  assert.deepEqual(lighting.cameraUp.value.toArray(), new THREE.Vector3(e[4], e[5], e[6]).normalize().toArray());
});
