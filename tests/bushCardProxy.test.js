import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { createBushCardProxyGeometry, usesCardProxy } from '../src/editor/stylized/lod/bushCardProxy.js';
import { createBushProxyPrototype } from '../src/editor/stylized/BushRenderAssets.js';

function cards(sizes) {
  const position = [], uv = [];
  sizes.forEach((size, index) => {
    position.push(index, 0, 0, index + size, 0, 0, index, size, 0);
    uv.push(0, 0, 1, 0, 0, 1);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

test('a card proxy keeps the largest triangles in source order with their attributes', () => {
  const proxy = createBushCardProxyGeometry(cards([1, 4, 2, 3]), 2, 0);
  const position = proxy.getAttribute('position');
  assert.equal(position.count, 6);
  assert.deepEqual([position.getX(0), position.getX(1)], [1, 5], 'the size-4 card first');
  assert.deepEqual([position.getX(3), position.getX(4)], [3, 6], 'then the size-3 card');
  assert.equal(proxy.getAttribute('uv').getX(1), 1);
  assert.equal(proxy.userData.proxyKind, 'leaf-cards');
  // Areas 16, 9, 4, 1 of 30: 0.6 of it (18) needs the two largest, 0.9 (27) three.
  assert.equal(createBushCardProxyGeometry(cards([1, 4, 2, 3]), 1, 0.6).getAttribute('position').count, 6);
  assert.equal(createBushCardProxyGeometry(cards([1, 4, 2, 3]), 1, 0.9).getAttribute('position').count, 9);
});

test('only listed meshes take card proxies, and they wear the near material', () => {
  assert.equal(usesCardProxy('/assets/bushes/bush-arid-ocotillo-01.glb'), true);
  assert.equal(usesCardProxy('/assets/bushes/bush2.glb'), false);
  const material = new THREE.MeshLambertNodeMaterial();
  const proxy = createBushProxyPrototype({ geometry: cards([1, 2]), material, height: 2, prototypeId: 'p',
    scenePath: '/assets/bushes/bush-tropical-palm-shrub-01.glb', instanceBiomeLook: true });
  assert.ok(proxy.material === material);
  assert.equal(proxy.instanceBiomeLook, true);
  assert.equal(proxy.geometry.getAttribute('position').count, 6);
});
