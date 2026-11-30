import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { iterateTreeLod, rebuildTreeLod } from '../src/editor/stylized/TreeLodAssembler.js';
import { createInstancedRenderers, createLazyInstancedRenderers } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { bindInitialInstancePreparation } from '../src/render/preparation/InitialInstancePreparation.js';

const part = () => ({ geometry: new THREE.PlaneGeometry(), material: new THREE.MeshStandardMaterial(), kind: 'leaf' });

/** Two prototypes of two parts each, holding two fallback trees per prototype and growing to at most nine. */
function fixture(create = createInstancedRenderers) {
  const root = new THREE.Group();
  const renderer = {};
  const options = { root, renderer, partsByPrototype: [[part(), part()], [part(), part()]], capacity: 2, name: 'fallback', tintLeaves: true };
  const pool = create(options);
  const state = { placements: [] };
  const request = {
    plan: { entries: [{ chunkX: 0, chunkZ: 0, chunkDistance: 4, representations: [{ band: 'impostor', fade: 1 }] }] },
    manifestStore: { getOrSchedule: () => state.placements, setActive() {} },
    prototypeCount: 2, prototypeWidth: 8, prototypeHeight: 10, impostorAtlases: [], impostorBatches: [],
    renderers: [], proxyRenderers: [], fallbackImpostorRenderers: pool, clusterRenderers: [],
    fallbackGrowthOptions: { ...options, maxCapacity: 9 },
  };
  const trees = count => {
    state.placements = Array.from({ length: count }, (_, index) => ({ prototypeIndex: 0, x: index, height: 1, z: -index,
      scale: 1, rotationY: 0, priority: index / 16, stableId: `tree:${index}` }));
  };
  return { root, renderer, pool, request, trees };
}

const staged = request => ({ ...request, getPublicationBudget: () => null, getPublicationAnchor: () => ({ x: 0, z: 0 }) });
const counts = parts => parts.map(mesh => mesh.count);
const capacities = parts => parts.map(mesh => mesh.instanceMatrix.count);

for (const [mode, publish] of [['direct', value => value], ['staged', staged]]) {
  test(`${mode}: an overflowing prototype grows without dropping a tree or touching the others`, () => {
    const { root, pool, request, trees } = fixture();
    const other = pool[1];
    const before = pool[0];
    trees(2);
    rebuildTreeLod(publish(request));
    assert.ok(pool[0] === before, 'a full pool does not grow');
    trees(5);
    rebuildTreeLod(publish(request));
    assert.deepEqual(capacities(pool[0]), [8, 8]);
    assert.deepEqual(counts(pool[0]), [5, 5]);
    assert.ok(pool[0].every(mesh => mesh.visible && root.children.includes(mesh)));
    assert.equal(pool[0][0].name, 'fallback-0-0');
    const matrix = new THREE.Matrix4();
    for (let index = 0; index < 5; index++) {
      pool[0][0].getMatrixAt(index, matrix);
      assert.equal(matrix.elements[12], index);
    }
    assert.ok(before.every(mesh => !root.children.includes(mesh)));
    assert.ok(pool[1] === other, 'other prototypes keep their meshes');
    assert.equal(root.children.length, 4);
    assert.equal(PerfCounters.get('forestInstancesDroppedByCapacity'), 0);
  });

  test(`${mode}: growth stops at the full capacity and then reports drops`, () => {
    const { pool, request, trees } = fixture();
    trees(12);
    rebuildTreeLod(publish(request));
    assert.deepEqual(capacities(pool[0]), [9, 9]);
    assert.equal(PerfCounters.get('forestInstancesDroppedByCapacity'), 3);
  });

  test(`${mode}: a rebuild cancelled at any step keeps the old trees and leaks nothing`, () => {
    const { root, pool, request, trees } = fixture();
    trees(2);
    rebuildTreeLod(publish(request));
    const before = pool[0];
    trees(5);
    let steps = 0;
    for (let iterator = iterateTreeLod(publish(request)); !iterator.next().done; steps++);
    assert.ok(pool[0] !== before, 'an overflowing pool grows');

    const again = fixture();
    again.trees(2);
    rebuildTreeLod(publish(again.request));
    const kept = again.pool[0];
    again.trees(5);
    for (let stop = 1; stop <= steps; stop++) {
      const iterator = iterateTreeLod(publish(again.request));
      for (let step = 0; step < stop; step++) iterator.next();
      iterator.return();
      assert.ok(again.pool[0] === kept, `stopped after ${stop} of ${steps}`);
      assert.deepEqual(counts(kept), [2, 2]);
      assert.ok(kept.every(mesh => mesh.visible));
      assert.equal(again.root.children.length, 4);
    }
    assert.equal(root.children.length, 4);
  });
}

test('a lazy pool grows only what it has allocated', () => {
  const { root, pool, request, trees } = fixture(createLazyInstancedRenderers);
  trees(5);
  rebuildTreeLod(request);
  assert.deepEqual(capacities(pool[0]), [8, 8]);
  assert.equal(pool[1].length, 0);
  assert.equal(root.children.length, 2);
});

for (const [mode, publish] of [['direct', value => value], ['staged', staged]]) test(`${mode}: the old trees stay until the larger draws are prepared`, () => {
  const { renderer, pool, request, trees } = fixture();
  trees(2);
  rebuildTreeLod(publish(request));
  const before = pool[0];
  trees(5);
  let ready = false;
  const release = bindInitialInstancePreparation(renderer, {
    acquireInitialInstanceHandoff: () => ({ timeoutMs: 60000, ready: () => ready, release() {} }),
    registerInitialInstance() {}, cancel() {},
  });
  try {
    const iterator = iterateTreeLod(publish(request));
    for (let step = 0; step < 200; step++) assert.equal(iterator.next().done, false);
    assert.ok(pool[0] === before, 'the old meshes stay until the larger draws are prepared');
    assert.deepEqual(counts(before), [2, 2]);
    ready = true;
    while (!iterator.next().done);
    assert.deepEqual(counts(pool[0]), [5, 5]);
  } finally { release(); }
});

for (const [mode, publish] of [['direct', value => value], ['staged', staged]]) test(`${mode}: larger draws that are never prepared are not hidden`, () => {
  const { renderer, pool, request, trees } = fixture();
  trees(2);
  rebuildTreeLod(publish(request));
  trees(5);
  const registered = new Set();
  const release = bindInitialInstancePreparation(renderer, {
    acquireInitialInstanceHandoff: () => ({ timeoutMs: 0, ready: () => false, release() {} }),
    registerInitialInstance: mesh => registered.add(mesh), cancel() {},
  });
  try {
    rebuildTreeLod(publish(request));
    assert.deepEqual(counts(pool[0]), [5, 5]);
    assert.ok(pool[0].every(mesh => mesh.visible && !registered.has(mesh)));
  } finally { release(); }
});
