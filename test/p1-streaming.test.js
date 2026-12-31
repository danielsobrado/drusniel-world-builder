import test from 'node:test';
import assert from 'node:assert/strict';
import { InstancedBufferGeometry, InstancedBufferAttribute, MeshBasicMaterial, Scene } from 'three/webgpu';
import { MeadowTileLayer } from '../src/editor/stylized/meadow/MeadowTileLayer.js';
import { MeadowRankCache } from '../src/editor/stylized/meadow/MeadowRankCache.js';
import { SurfaceExitStage } from '../src/editor/locations/SurfaceExitStage.js';
import { destinationTerrainPublished, partitionDestinationKey } from '../src/editor/world/DestinationTerrainReadiness.js';
import { frame } from '../src/config/FrameArchitecture.js';

function meadow(preparation = null) {
  const template = new InstancedBufferGeometry();
  template.instanceCount = 4;
  template.userData.meadow = { tileSize: 8, cards: false };
  for (const [name, size] of [['instancePosition', 4], ['instanceRotation', 2], ['instanceData', 4]]) {
    template.setAttribute(name, new InstancedBufferAttribute(new Float32Array(4 * size), size));
  }
  for (let i = 0; i < 4; i++) template.getAttribute('instanceData').setY(i, i);
  const worldStore = { generator: {}, worldStateEpoch: 0 };
  const ground = { revision: 1, samples: 0, terrainView: { worldStore },
    revisionAt() { return this.revision; },
    forTile() { return { revision: this.revision, sample: () => { this.samples++; return true; } }; } };
  const layer = new MeadowTileLayer({ scene: new Scene(), name: 'test', tileSize: 8,
    templates: { near: template }, material: new MeshBasicMaterial(), selectBand: d => d === 0 ? 'near' : null,
    reach: 1, ground, getDrawPreparation: () => preparation });
  layer.reserveRecovery = true;
  const update = (x, enabled = true, origin = 0) =>
    layer.update({ x, z: 4 }, { x: origin, z: 0 }, enabled ? Infinity : 0, 1, null, enabled);
  return { layer, ground, worldStore, update };
}

test('a stationary camera recovers after cuts without a normal build turn and reuses canonical ranks', () => {
  const { layer, ground, worldStore, update } = meadow();
  for (const x of [4, 804, -796, 4]) update(x, false);
  assert.equal(ground.samples, 0);
  layer.nextRecovery = 0;
  update(4, false);
  const tile = layer.tiles.get('0:0');
  assert.equal(tile.visibleRevision, 1);
  assert.equal(ground.samples, 4);
  update(804);
  assert.ok(layer.getState().cachedRankBytes > 0);
  update(4, true, 32);
  assert.equal(ground.samples, 8);
  assert.equal(layer.stats.visibleMissing, 0);
  ground.revision++;
  update(4);
  assert.equal(ground.samples, 12);
  worldStore.worldStateEpoch++;
  update(4, false);
  assert.equal(layer.getState().cachedRankBytes, 0);
  assert.equal(layer.stats.stems, 0);
  update(4);
  assert.equal(ground.samples, 16);
  layer.dispose();
});

test('a cancelled preparation is requeued and packed rows alone do not certify visibility', () => {
  let ready = false, requests = 0;
  const prep = { pending: new Set(), register(mesh) { requests++; this.pending.add(mesh); },
    isMaterialReady: () => ready, cancel() {} };
  const { layer, update } = meadow(prep);
  update(4);
  assert.equal(layer.stats.visibleMissing, 1);
  prep.pending.clear();
  update(4);
  assert.equal(requests, 2);
  ready = true;
  update(4);
  assert.equal(layer.stats.visibleMissing, 0);
  layer.dispose();
});

test('rank cache recycles only evicted or invalid buffers', () => {
  const released = [];
  const cache = new MeadowRankCache((band, output) => released.push(output), 12, 2);
  const make = () => ({ revision: 'r', band: 'near', output: { data: new Float32Array(1),
    position: new Float32Array(1), rotation: new Float32Array(1) } });
  const a = make(), b = make();
  cache.put('a', a);
  cache.put('b', b);
  assert.deepEqual(released, [a.output]);
  assert.equal(cache.take('b', 'edited'), null);
  assert.equal(cache.bytes, 0);
  assert.equal(released.length, 2);
});

test('surface preparation pauses under pressure, warms the anchor first and ignores stale callbacks', async () => {
  let now = 0, release, disposed = 0;
  const calls = [];
  const store = { chunkWorker: {}, tileSize: 1, chunkSize: 16, requestChunk(x, z) {
    calls.push([x, z]); return new Promise(resolve => { release = resolve; });
  } };
  const view = { slots: Array(25), streamingConfig: { loadRadius: 2 }, worldStore: store };
  const stage = new SurfaceExitStage(view, () => ({ prepare: () => true, dispose: () => disposed++ }), () => now);
  const feet = { x: 0, y: 0, z: 0 }, location = { exits: [{ ...feet, id: 'out' }] };
  const tick = (ms = 16) => stage.update(now += ms, location, feet);
  stage.begin({ x: -1, z: 17 });
  tick(frame.exit.delayMs + 1);
  for (let i = 0; i < 12; i++) assert.equal(tick(80), true, 'a slow frame leaves the GPU warmup to its own limits');
  assert.equal(calls.length, 0);
  for (let i = 0; i < 12; i++) assert.equal(tick(), false, 'the GPU warmup waits for terrain');
  assert.deepEqual(calls, [[-1, -2]]);
  release();
  await Promise.resolve();
  location.site = { links: { out: true } };
  for (let i = 0; i < 10; i++) tick();
  assert.equal(calls.length, 1);
  location.site = null;
  tick();
  assert.equal(calls.length, 2);
  stage.begin({ x: 100, z: 100 });
  release();
  await Promise.resolve();
  assert.equal(stage.visit.index, 0);
  assert.equal(disposed, 1);
  store.worldStateEpoch = 1;
  tick();
  assert.equal(stage.visit, null);
});

test('return waits for visible destination terrain even without partition streaming', () => {
  const view = { worldStore: { tileSize: 1, chunkSize: 16 }, slots: [] };
  const key = partitionDestinationKey(view, { x: 0, z: 0 }, true);
  assert.equal(destinationTerrainPublished(view, key), false);
  const slot = { key, page: {}, activeDescriptor: { key }, mesh: { visible: false } };
  view.slots.push(slot);
  assert.equal(destinationTerrainPublished(view, key), false);
  slot.mesh.visible = true;
  assert.equal(destinationTerrainPublished(view, key), true);
});
