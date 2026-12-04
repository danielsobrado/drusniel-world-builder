import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { fitBushProxyLobes, triangleCoverage } from '../scripts/lib/bush-proxy-lobes.mjs';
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

test('a shrub with a fitted layout keeps the proxy triangle budget and stays inside its bounds', () => {
  const lobes = fittedBushProxyLobes('/assets/bushes/bamboo_bush.glb', 0);
  assert.ok(lobes, 'every shipped shrub has fitted lobes');
  assert.equal(fittedBushProxyLobes('assets\\bushes\\bamboo_bush.glb'), lobes);
  assert.equal(fittedBushProxyLobes('/assets/bushes/missing.glb'), null);
  const source = new THREE.BoxGeometry(2.17, 2.52, 1.93).translate(0, 1.26, 0); // bamboo_bush bounds
  const proxy = createBushProxyGeometry(source, { profile: 'tallCane', lobes });
  assert.equal(proxy.userData.proxyLobesFitted, true);
  assert.equal(proxy.getAttribute('position').count / 3, BUSH_PROXY_TRIANGLES);
  source.computeBoundingBox();
  // Placed in the shrub's own space, not stretched to its box: a sparse plant's lobes leave its gaps open.
  const inside = source.boundingBox.clone().expandByScalar(0.05);
  assert.ok(inside.containsBox(proxy.boundingBox));
  const size = proxy.boundingBox.getSize(new THREE.Vector3());
  assert.ok(size.y > 2.3 && size.x < 1.9 && size.z < 1.7, `cane lobes keep their tall, narrow layout: ${size.toArray()}`);
  assert.equal(createBushProxyGeometry(source, { profile: 'tallCane' }).userData.proxyLobesFitted, false);
});

test('triangle coverage is the share of a card the alpha cutout keeps', () => {
  // Left half of a 4x1 atlas is opaque.
  const alpha = { data: Uint8Array.from([255, 255, 0, 0]), width: 4, height: 1 };
  const left = [0, 0, 0.45, 0, 0, 1];
  const right = [0.55, 0, 1, 0, 0.55, 1];
  const [kept, cut] = triangleCoverage([...left, ...right], alpha, 0.45);
  assert.equal(kept, 1);
  assert.equal(cut, 0);
  // UVs outside 0..1 wrap like a repeating sampler.
  assert.equal(triangleCoverage(left.map((v, i) => (i % 2 === 0 ? v + 1 : v)), alpha, 0.45)[0], 1);
});

test('a transparent card does not pull a lobe toward it', () => {
  const centres = [[-2, 0, 0], [2, 0, 0], [0, 2, 0], [0, -2, 1], [0, 0, -2]];
  const triangles = clusteredTriangles(centres);
  // A heavy far-off card that the cutout removes entirely.
  const stray = [6, 6, 6, 9, 6, 6, 6, 9, 6];
  const opaque = new Float32Array(triangles.length / 9).fill(1);
  const weighted = fitBushProxyLobes([...triangles, ...stray], 5, [...opaque, 0]);
  const unweighted = fitBushProxyLobes([...triangles, ...stray], 5);
  assert.notDeepEqual(weighted, unweighted, 'the stray card moves an unweighted lobe');
  const axis = (a) => [...triangles, ...stray].filter((_, i) => i % 3 === a);
  const mid = [0, 1, 2].map((a) => (Math.min(...axis(a)) + Math.max(...axis(a))) / 2);
  const extent = Math.max(...[0, 1, 2].map((a) => Math.max(...axis(a)) - Math.min(...axis(a))));
  const world = (lobe) => lobe.slice(0, 3).map((v, a) => v * extent + mid[a]);
  assert.ok(weighted.every((lobe) => Math.hypot(...world(lobe).map((v, a) => v - [7, 7, 6][a])) > 3), 'no weighted lobe sits on the stray card');
});
