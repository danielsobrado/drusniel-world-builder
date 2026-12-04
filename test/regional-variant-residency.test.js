import assert from 'node:assert/strict';
import test from 'node:test';
import { StylizedVariantResidency } from '../src/editor/stylized/StylizedVariantResidency.js';

test('layer-local windows avoid remote variants and detect rare resident tiles', () => {
  const layer = (id, residentRadius, eligibleTileIds) => ({
    id, residentRadius, eligibleTileIds,
    definitions: [{ id: 'generic' }, { id: 'rare', tileIds: [7] }, { id: 'remote', tileIds: [9] }],
  });
  const close = layer('close', 1, [7, 9]), far = layer('far', 3, [7, 9]), aquatic = layer('aquatic', 1, [0]);
  const terrainView = {
    focusChunk: { chunkX: 0, chunkZ: 0 },
    worldStore: { chunkSize: 4 },
    tileMap: { get: x => x >= 12 ? 9 : 3 },
    slots: [{ descriptor: { chunkX: 0, chunkZ: 0 }, pageRevision: 1,
      page: { tiles: Uint8Array.from([3, 3, 7, 3]) } }],
  };
  const residency = new StylizedVariantResidency({
    terrainView, prefetchChunks: 0, samplesPerChunkAxis: 1, layers: [close, far, aquatic],
  });
  residency.rescan();
  assert.deepEqual([...close.requiredKeys].sort(), ['generic', 'rare']);
  assert.deepEqual([...far.requiredKeys].sort(), ['generic', 'rare', 'remote']);
  assert.equal(aquatic.requiredKeys.size, 0);
});

test('bush residency releases departed sources, cancels stale installs, and reacquires on return', async () => {
  const events = [];
  const terrainView = {
    focusChunkKey: '0:0',
    focusChunk: { chunkX: 0, chunkZ: 0 },
    worldStore: { chunkSize: 4 },
    tileMap: { get: x => x < 4 ? 6 : 10 },
  };
  const layer = {
    id: 'bushes',
    residentRadius: 0,
    definitions: [{ scene: 'forest', tileIds: [6] }, { scene: 'tundra', tileIds: [10] }],
    acquireLease(scene) {
      events.push(`load ${scene}`);
      return { scene, ready: Promise.resolve(scene), release: () => events.push(`release ${scene}`) };
    },
    releaseLease: lease => lease.release(),
    evict: keys => events.push(`evict ${keys.join(',')}`),
    *apply([{ scene }]) {
      try {
        yield;
        events.push(`install ${scene}`);
      } finally {
        events.push(`close ${scene}`);
      }
    },
  };
  const residency = new StylizedVariantResidency({ terrainView, layers: [layer], prefetchChunks: 0 });
  residency.rescan();
  residency.pumpLoads();
  await Promise.resolve();
  residency.pumpApplies();
  terrainView.focusChunk = { chunkX: 1, chunkZ: 0 };
  residency.rescan();
  residency.evictOutsideWindow();
  residency.pumpLoads();
  await Promise.resolve();
  residency.pumpApplies(() => true);
  terrainView.focusChunk = { chunkX: 0, chunkZ: 0 };
  residency.rescan();
  residency.evictOutsideWindow();
  residency.pumpLoads();
  await Promise.resolve();
  residency.pumpApplies();
  assert.deepEqual(events, [
    'load forest', 'install forest', 'close forest', 'evict forest', 'release forest',
    'load tundra', 'close tundra', 'release tundra', 'load forest', 'install forest', 'close forest',
  ]);
});
