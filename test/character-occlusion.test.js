import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  characterOcclusionUniforms,
  configureCharacterOcclusion,
  updateCharacterOcclusion,
} from '../src/editor/character/CharacterOcclusion.js';

configureCharacterOcclusion({ radiusHeights: 1, edge: 0.5 });

const renderer = {
  getDrawingBufferSize(target) {
    return target.set(1600, 900);
  },
};

function camera() {
  const value = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  value.position.set(0, 2, 4);
  value.lookAt(0, 1, 0);
  value.updateMatrixWorld(true);
  return value;
}

test('the opening centres on the character and keeps its metres at any distance', () => {
  updateCharacterOcclusion({ renderer, camera: camera(), target: new THREE.Vector3(0, 1, 0), height: 1.8 });
  const { center, scale, radius, depth, strength } = characterOcclusionUniforms;
  assert.equal(strength.value, 1);
  assert.ok(Math.abs(center.value.x - 800) < 1e-6 && Math.abs(center.value.y - 450) < 1e-6);
  assert.ok(Math.abs(depth.value - Math.hypot(4, 1)) < 1e-9);
  const pixels = () => radius.value * scale.value / depth.value;
  const near = pixels();
  assert.equal(radius.value, 1.8);
  const far = camera();
  far.position.set(0, 2, 12);
  far.lookAt(0, 1, 0);
  far.updateMatrixWorld(true);
  updateCharacterOcclusion({ renderer, camera: far, target: new THREE.Vector3(0, 1, 0), height: 1.8 });
  assert.equal(radius.value, 1.8);
  assert.ok(pixels() < near / 2);
});

test('a reduced scene resolution shrinks the window with it', () => {
  updateCharacterOcclusion({ renderer, camera: camera(), target: new THREE.Vector3(0, 1, 0), height: 1.8, pixelScale: 0.5 });
  assert.ok(Math.abs(characterOcclusionUniforms.center.value.x - 400) < 1e-6);
});

test('first person, a character behind the camera, or disabling switches the cut off', () => {
  updateCharacterOcclusion({ renderer, camera: camera(), target: new THREE.Vector3(0, 1, 10), height: 1.8 });
  assert.equal(characterOcclusionUniforms.strength.value, 0);
  updateCharacterOcclusion({ renderer, camera: camera(), target: new THREE.Vector3(0, 1, 0), height: 1.8, enabled: false });
  assert.equal(characterOcclusionUniforms.strength.value, 0);
});

test('without settings the trees stay whole', (t) => {
  t.after(() => configureCharacterOcclusion({ radiusHeights: 1, edge: 0.5 }));
  configureCharacterOcclusion(null);
  updateCharacterOcclusion({ renderer, camera: camera(), target: new THREE.Vector3(0, 1, 0), height: 1.8 });
  assert.equal(characterOcclusionUniforms.strength.value, 0);
});
