import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { fitBushProxyLobes } from '../scripts/lib/bush-proxy-lobes.mjs';
import { BUSH_PROXY_TRIANGLES, createBushProxyGeometry, fittedBushProxyLobes } from '../src/editor/stylized/BushRenderAssets.js';

/** A small triangle at each of five well-separated cluster centres, several per cluster. */
function clusteredTriangles(centres) {
  const triangles = [];
  for (const [x, y, z] of centres) {
    for (let k = 0; k < 6; k += 1) {
      const d = 0.05 * (k - 2.5);
      triangles.push(x + d, y, z, x + d + 0.1, y, z, x + d, y + 0.1, z + 0.05);
    }
  }
  return triangles;
}

test('fitted proxy lobes land on the shrub leaf clusters', () => {
  const centres = [[-2, 0, 0], [2, 0, 0], [0, 2, 0], [0, -2, 1], [0, 0, -2]];
  const triangles = clusteredTriangles(centres);
  const lobes = fitBushProxyLobes(triangles);
  assert.equal(lobes.length, 5);
  // Lobes are centred on the bounds and divided by the largest extent.
  const axis = (a) => triangles.filter((_, i) => i % 3 === a);
  const mid = [0, 1, 2].map((a) => (Math.min(...axis(a)) + Math.max(...axis(a))) / 2);
  const extent = Math.max(...[0, 1, 2].map((a) => Math.max(...axis(a)) - Math.min(...axis(a))));
  // Every cluster is owned by exactly one lobe whose centre sits on it.
  const found = centres.map((c) => lobes.findIndex((lobe) => Math.hypot(...c.map((v, a) => lobe[a] * extent + mid[a] - v)) < 0.4));
  assert.ok(found.every((index) => index >= 0), `unmatched cluster: ${JSON.stringify(lobes)}`);
  assert.equal(new Set(found).size, 5);
  assert.deepEqual(fitBushProxyLobes(clusteredTriangles(centres)), lobes, 'deterministic');
});

test('a shrub with a fitted layout keeps the proxy triangle budget and its bounds', () => {
  const lobes = fittedBushProxyLobes('/assets/bushes/bamboo_bush.glb', 0);
  assert.ok(lobes, 'every shipped shrub has fitted lobes');
  assert.equal(fittedBushProxyLobes('assets\\bushes\\bamboo_bush.glb'), lobes);
  assert.equal(fittedBushProxyLobes('/assets/bushes/missing.glb'), null);
  const source = new THREE.BoxGeometry(2, 3, 1.5).translate(0, 1.5, 0);
  const proxy = createBushProxyGeometry(source, { profile: 'tallCane', lobes });
  assert.equal(proxy.userData.proxyLobesFitted, true);
  assert.equal(proxy.getAttribute('position').count / 3, BUSH_PROXY_TRIANGLES);
  source.computeBoundingBox();
  assert.ok(proxy.boundingBox.min.distanceTo(source.boundingBox.min) < 1e-4);
  assert.ok(proxy.boundingBox.max.distanceTo(source.boundingBox.max) < 1e-4);
  assert.equal(createBushProxyGeometry(source, { profile: 'tallCane' }).userData.proxyLobesFitted, false);
});
