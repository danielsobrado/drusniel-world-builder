import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { completeIterator } from '../src/editor/stylized/ResumableIterator.js';
import { iterateAuthoredBushLods } from '../src/editor/stylized/forest/AuthoredBushLods.js';

test('authored shrub LODs share a placement pivot and produce one prototype', () => {
  const scene = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const near = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), material);
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  near.name = 'ez-shrub-lod0';
  proxy.name = 'ez-shrub-lod1';
  near.position.set(5, 2, 7);
  proxy.position.set(6, 2, 7);
  scene.add(near, proxy);
  const results = completeIterator(iterateAuthoredBushLods(scene, 1));
  assert.equal(results.length, 1);
  const { geometry, authoredProxy } = results[0];
  try {
    assert.deepEqual(geometry.boundingBox.min.toArray(), [-2,0,-2]);
    assert.deepEqual(authoredProxy.geometry.boundingBox.min.toArray(), [0,1,-1]);
    assert.deepEqual(authoredProxy.geometry.boundingBox.max.toArray(), [2,3,1]);
  } finally {
    geometry.dispose(); authoredProxy.geometry.dispose();
    near.geometry.dispose(); proxy.geometry.dispose(); material.dispose();
  }
});
