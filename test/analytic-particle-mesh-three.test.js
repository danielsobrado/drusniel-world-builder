import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { createAnalyticParticleMesh, particleDrawCount, setParticleDrawCount } from '../src/editor/stylized/ambient/AnalyticParticleMesh.js';

test('Three.js geometry and instance prefix match the control without matrix storage', () => {
  const material = new THREE.MeshBasicNodeMaterial();
  const a = createAnalyticParticleMesh(THREE, material, 128);
  const b = createAnalyticParticleMesh(THREE, material, 128, true);
  try {
    assert.equal(a.isInstancedMesh, true);
    assert.equal(b.geometry.isInstancedBufferGeometry, true);
    assert.equal(b.instanceMatrix, undefined);
    assert.equal(a.instanceMatrix.array.byteLength, 128 * 64);
    const identity = new THREE.Matrix4();
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < 128; i++) {
      a.getMatrixAt(i, matrix);
      assert.ok(matrix.equals(identity));
    }
    assert.deepEqual(a.geometry.index.array, b.geometry.index.array);
    for (const name of Object.keys(a.geometry.attributes)) {
      assert.deepEqual(a.geometry.attributes[name].array, b.geometry.attributes[name].array);
    }
    for (const count of [128, 37, 0, 128]) {
      setParticleDrawCount(a, count, 128);
      setParticleDrawCount(b, count, 128);
      assert.equal(particleDrawCount(a), particleDrawCount(b));
    }
  } finally {
    a.dispose(); a.geometry.dispose(); b.geometry.dispose(); material.dispose();
  }
});

test('disc geometry retains instance prefixes with and without matrix storage', () => {
  const material = new THREE.MeshBasicNodeMaterial();
  const a = createAnalyticParticleMesh(THREE, material, 128, false, true);
  const b = createAnalyticParticleMesh(THREE, material, 128, true, true);
  try {
    assert.equal(a.geometry.getAttribute('position').count, 8);
    assert.equal(a.geometry.index.count, 18);
    assert.equal(b.instanceMatrix, undefined);
    assert.deepEqual(a.geometry.index.array, b.geometry.index.array);
    for (const name of ['position', 'normal', 'uv']) {
      assert.deepEqual(a.geometry.getAttribute(name).array, b.geometry.getAttribute(name).array);
    }
    for (const count of [128, 37, 0, 128]) {
      setParticleDrawCount(a, count, 128);
      setParticleDrawCount(b, count, 128);
      assert.equal(particleDrawCount(a), count);
      assert.equal(particleDrawCount(b), count);
    }
  } finally {
    a.dispose(); a.geometry.dispose(); b.geometry.dispose(); material.dispose();
  }
});
