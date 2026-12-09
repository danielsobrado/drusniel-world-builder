import assert from 'node:assert/strict';
import test from 'node:test';
import { PreparedPlacementStore } from '../src/editor/world/PreparedPlacementStore.js';
import { RockManifestStore } from '../src/editor/stylized/RockManifestStore.js';

test('PreparedPlacementStore clears retained placement arrays on world switch (baseTerrainRevision change)', () => {
  const cancelled = [];
  const worldStore = {
    tileSize: 2,
    chunkSize: 64,
    baseTerrainRevision: 1,
    generator: { id: 'procedural' },
    chunkWorker: { cancel: (x, z, prefix) => cancelled.push(`${prefix}${x}:${z}`) },
    installPreparedSamples() {},
  };
  const store = new PreparedPlacementStore({
    worldStore,
    revisionTracker: { signature: () => 'rev0' },
    config: { trees: {}, rocks: {}, water: {}, path: {} },
  });
  try {
    store.setWindow(0, 0, 2);
    store.entries.set('0:0', { page: { arrayBytes: 1024 * 1024 }, signature: 's', used: 1 });
    store.arrayBytes = 1024 * 1024;
    store.pending.set('1:0', { x: 1, z: 0, signature: 's', generator: worldStore.generator });

    // Switch world (bump baseTerrainRevision & swap generator)
    worldStore.baseTerrainRevision = 2;
    worldStore.generator = { id: 'astalor' };
    store.setWindow(10, 10, 2);

    assert.equal(store.entries.size, 0, 'stale world placement entries must be cleared');
    assert.equal(store.arrayBytes, 0, 'tracked placement bytes must reset to 0');
    assert.equal(store.pending.size, 0, 'in-flight placement requests must be cleared');
    assert.deepEqual(cancelled, ['placement:1:0']);
  } finally {
    store.dispose();
  }
});

test('RockManifestStore clears cached manifests and halos on world switch', () => {
  const worldStore = { baseTerrainRevision: 1 };
  const placementsByChunk = new Map([['0:0', [{ id: 'r1' }]]]);
  const view = {
    manifestBuildBudgetMs: 3,
    placementsByChunk,
    terrainView: { worldStore, focusChunk: { chunkX: 0, chunkZ: 0 } },
    prototypes: [{}],
    manifestKey: () => 'k',
  };
  const store = new RockManifestStore(view);
  try {
    store.setWindow(0, 0, 2);
    store.cache.set('0:0', { key: 'k', placements: [{ id: 'r1' }], signature: 's', used: 1 });
    store.halos.set('0:0:1', { token: 't', snapshot: {} });
    store.haloSignatures.set('0:0:1', 'sig');

    worldStore.baseTerrainRevision = 2;
    store.setWindow(10, 10, 2);

    assert.equal(store.cache.size, 0);
    assert.equal(store.halos.size, 0);
    assert.equal(store.haloSignatures.size, 0);
    assert.equal(placementsByChunk.size, 0);
  } finally {
    store.dispose();
  }
});
