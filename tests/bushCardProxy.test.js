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

test('curved sprays keep their atlas rectangles, near material and source bounds within the triangle budget', () => {
  const geometry = new THREE.BufferGeometry();
  const positions = [], uvs = [], indices = [];
  for (let k = 0; k < 70; k++) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const i = positions.length / 3;
        positions.push(k % 10 + col / 3, Math.floor(k / 10) + row / 3, row === 1 ? 0.2 : 0);
        uvs.push(0.25 + col / 8, row / 2);
        if (row && col) indices.push(i - 4, i - 3, i, i, i - 1, i - 4);
      }
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const material = new THREE.MeshLambertNodeMaterial({ map: new THREE.Texture() });
  const make = () => createBushProxyPrototype({
    geometry, material, height: 7, prototypeId: 'grid', proxyLobes: [], instanceBiomeLook: true,
  });
  const a = make(), b = make();
  assert.equal(a.material, material);
  assert.equal(a.geometry.userData.proxyKind, 'leaf-cards');
  assert.equal(a.geometry.index.count, 300);
  assert.equal(a.geometry.attributes.position.count, 200);
  assert.deepEqual(a.geometry.attributes.position.array, b.geometry.attributes.position.array);
  assert.ok(geometry.boundingBox.containsBox(a.geometry.boundingBox));
  assert.deepEqual([...a.geometry.attributes.uv.array.slice(0, 8)], [0.25, 0, 0.5, 0, 0.25, 1, 0.5, 1]);
  assert.ok(a.geometry.attributes.position.getZ(0) > 0, 'flat cards retain the original curved blade centre');
  assert.deepEqual([...geometry.attributes.position.array], positions.map(Math.fround));
  for (const asset of [geometry, a.geometry, b.geometry, material.map, material]) asset.dispose();
});
