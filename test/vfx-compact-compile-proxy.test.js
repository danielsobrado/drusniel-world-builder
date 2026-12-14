import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PARTICLE_STREAMS } from '../src/editor/vfx/particles/ParticleBufferWriter.js';
import { createVfxCompileProxy } from '../src/editor/vfx/render/VfxCompileProxy.js';

test('compact VFX proxy preserves vertex layout with one private instance', () => {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  for (const name of PARTICLE_STREAMS) {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(128 * 4).fill(2), 4).setUsage(THREE.StreamDrawUsage);
    attribute.name = name;
    geometry.setAttribute(name, attribute);
  }
  geometry.instanceCount = 9;
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'vfx-particles';
  const proxy = createVfxCompileProxy(mesh, true);
  const control = createVfxCompileProxy(mesh);
  try {
    assert.equal(proxy.name, mesh.name);
    assert.equal(proxy.material, material);
    assert.equal(proxy.geometry.instanceCount, 1);
    assert.equal(geometry.instanceCount, 9);
    for (const name of PARTICLE_STREAMS) {
      const source = geometry.getAttribute(name), copy = proxy.geometry.getAttribute(name);
      assert.equal(copy.count, 1);
      assert.equal(control.geometry.getAttribute(name).count, 128);
      assert.notEqual(copy.array, source.array);
      assert.equal(copy.itemSize, source.itemSize);
      assert.equal(copy.normalized, source.normalized);
      assert.equal(copy.usage, source.usage);
      assert.equal(copy.gpuType, source.gpuType);
      assert.equal(copy.meshPerAttribute, source.meshPerAttribute);
      assert.equal(copy.name, source.name);
      source.array[0] = 9;
      assert.equal(copy.array[0], 2);
    }
    assert.notEqual(proxy.geometry.index.array, geometry.index.array);
    assert.notEqual(proxy.geometry.getAttribute('position').array, geometry.getAttribute('position').array);
  } finally {
    proxy.geometry.dispose(); control.geometry.dispose(); geometry.dispose(); quad.dispose(); material.dispose();
  }
});

test('unknown layouts fall back to a normal private clone', () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const proxy = createVfxCompileProxy(new THREE.Mesh(geometry, material), true);
  try {
    assert.notEqual(proxy.geometry, geometry);
    assert.equal(proxy.geometry.getAttribute('position').count, geometry.getAttribute('position').count);
  } finally { proxy.geometry.dispose(); geometry.dispose(); material.dispose(); }
});
