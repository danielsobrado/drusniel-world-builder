import test from 'node:test';
import assert from 'node:assert/strict';
import { ResourceRefCache } from '../src/world-partition/ResourceRefCache.js';
import { ObjectCellProvider } from '../src/world-partition/providers/ObjectCellProvider.js';
import { directPageMemory, terrainMemoryDiagnostics, sceneLeaseDiagnostics } from '../src/world-partition/providers/ResourceMemoryDiagnostics.js';
import { WorldPartitionManager } from '../src/world-partition/WorldPartitionManager.js';
import { STREAMING_SOURCE_TYPE } from '../src/world-partition/StreamingSourceTracker.js';

test('logical owners are idempotent, bounded and do not fabricate memory allocations', () => {
  const cache = new ResourceRefCache();
  cache.reconcileOwner('objects:0:0', ['house', 'house']);
  cache.reconcileOwner('objects:0:0', ['house']);
  cache.reconcileOwner('objects:1:0', ['house']);
  assert.equal(cache.refCount('house'), 2);
  assert.equal(cache.totalBytes, 0);
  cache.reconcileOwner('objects:0:0', ['tree']);
  assert.equal(cache.refCount('house'), 1);
  cache.releaseOwner('objects:0:0');
  cache.releaseOwner('objects:0:0');
  cache.releaseOwner('objects:1:0');
  assert.equal(cache.getStats().logicalAssets, 0);
  assert.equal(cache.getStats().logicalOwners, 0);
  cache.reconcileOwner('new', ['tree']);
  cache.dispose();
  assert.equal(cache.refCount('tree'), 0);
});

test('owned cache allocations are retained until both physical and logical references leave', () => {
  let disposed = 0;
  const cache = new ResourceRefCache({ maxCacheBytes: 0 });
  cache.acquire('house', { bytes: 20, resource: { dispose: () => disposed++ } });
  cache.reconcileOwner('cell', ['house']);
  cache.release('house');
  assert.equal(cache.evictUnused(), 0);
  cache.releaseOwner('cell');
  assert.equal(cache.evictUnused(), 1);
  assert.equal(disposed, 1);
});

test('provider retries, repeated eviction and detach never leak or underflow asset references', async () => {
  const cache = new ResourceRefCache();
  const provider = new ObjectCellProvider({ resourceCache: cache, objectMap: {
    queryBounds: () => [{ definitionKey: 'house' }],
  } });
  const a = { key: '0:0', cx: 0, cz: 0 }, b = { key: '1:0', cx: 1, cz: 0 };
  const { payload } = await provider.loadCell(a);
  provider.uploadToGpu(a, payload);
  provider.uploadToGpu(a, payload);
  provider.uploadToGpu(b, payload);
  assert.equal(cache.refCount('object-model:house'), 2);
  provider.evictCell(a);
  provider.evictCell(a);
  assert.equal(cache.refCount('object-model:house'), 1);
  provider.onDetach();
  assert.equal(cache.refCount('object-model:house'), 0);
  assert.equal(cache.totalBytes, 0);
});

test('terrain diagnostics deduplicate shared backing buffers and distinguish renderer totals', () => {
  const buffer = new ArrayBuffer(32);
  const page = { tiles: new Uint8Array(buffer, 0, 8), heights: new Float32Array(buffer, 8, 4) };
  const other = { heights: new Float32Array(buffer), water: new Uint8Array(4) };
  assert.deepEqual(directPageMemory([page, page, other]), { pages: 2, buffers: 2, bytes: 36 });
  const view = { slots: [{ page }], renderer: { info: { memory: { total: 200 } } } };
  const result = terrainMemoryDiagnostics(view, { cache: new Map([['0', page]]) }, [other]);
  assert.equal(result.terrainPageBackingBuffers.bytes, 36);
  assert.equal(result.rendererReportedBytes, 200);
  assert.equal(result.rendererScope, 'whole-renderer');
  assert.equal(terrainMemoryDiagnostics({}, {}).rendererReportedBytes, null);
  assert.deepEqual(sceneLeaseDiagnostics({ entries: new Map([
    ['a', { refs: 2, scene: {} }], ['b', { refs: 1, scene: null }],
  ]) }), { entries: 2, references: 3, loaded: 1, pending: 1 });
});

test('stationary partition reevaluates when cache memory crosses a pressure boundary', () => {
  const manager = new WorldPartitionManager({ cellSizeMeters: 64, invertZ: false,
    config: { memory: { softCpuMiB: 1, hardCpuMiB: 2 } } });
  manager.upsertSource({ id: 'primary', type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 32, z: 32 }, safetyRadius: 0 }, 0);
  manager.update({ now: 0, budgetMs: 0 });
  manager.resourceCache.acquire('owned', { bytes: 3 * 1024 * 1024 });
  const pressured = manager.update({ now: 16, budgetMs: 0 });
  assert.equal(pressured.fastPath, false);
  assert.equal(pressured.budget.overHardMemory, true);
  manager.resourceCache.release('owned');
  manager.resourceCache.evictUnused({ targetBytes: 0 });
  const relieved = manager.update({ now: 32, budgetMs: 0 });
  assert.equal(relieved.fastPath, false);
  assert.equal(relieved.budget.overHardMemory, false);
  manager.dispose();
});
