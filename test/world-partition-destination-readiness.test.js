import test from 'node:test';
import assert from 'node:assert/strict';
import { partitionDestinationKey, destinationTerrainPublished } from '../src/editor/world/DestinationTerrainReadiness.js';
import { CameraCutCoordinator } from '../src/editor/world/CameraCutCoordinator.js';
import { readWorldReadiness } from '../src/editor/world/WorldReadiness.js';
import { settlementCoverageDraws, settlementDrawEvidence, visibleSettlementDraws } from '../src/world-partition/providers/SettlementDrawEvidence.js';

test('destination readiness rejects retained outgoing terrain and does not require offscreen GPU work', () => {
  const view = { worldPartition: { config: { enabled: true } },
    worldStore: { tileSize: 2, chunkSize: 32 }, focusChunk: { chunkX: -1, chunkZ: 1 },
    slots: [{ key: '-1:1', activeDescriptor: { key: '0:0' }, page: {}, mesh: { visible: true }, loading: true }] };
  const key = partitionDestinationKey(view, { x: -1, z: -65 });
  assert.equal(key, '-1:1');
  assert.equal(partitionDestinationKey(view), key);
  assert.equal(destinationTerrainPublished(view, key), false);
  view.slots[0].activeDescriptor = { key };
  view.slots[0].loading = false;
  assert.equal(destinationTerrainPublished(view, key), true);
  view.slots[0].mesh.visible = false;
  assert.equal(destinationTerrainPublished(view, key), false);
  view.worldPartition.config.enabled = false;
  assert.equal(partitionDestinationKey(view), null);
  assert.equal(destinationTerrainPublished(view, null), true);
});

test('player entry cannot pass with only unrelated terrain resident', () => {
  const terrainView = { worldPartition: { config: { enabled: true } }, focusChunk: { chunkX: 2, chunkZ: 3 },
    slots: [{ key: '2:3', activeDescriptor: { key: '1:3' }, page: {}, mesh: { visible: true } }],
    getStreamingStatus: () => ({ resident: 1, loading: 0, pendingCommits: 0, capacity: 1 }) };
  const playerController = { getStatus: () => ({ collision: { ready: true } }) };
  const read = () => readWorldReadiness({ terrainView, playerController });
  assert.equal(read().ready, false);
  assert.deepEqual(read().blockers, ['terrain:destination-not-published']);
  terrainView.slots[0].activeDescriptor = { key: '2:3' };
  assert.equal(read().ready, true);
});

test('settlement coverage uses active previous tier and skips hidden or empty draws', () => {
  const root = { visible: true }, mesh = { isMesh: true, isInstancedMesh: true, visible: true, count: 2, parent: root };
  const hidden = { ...mesh, visible: false };
  const tier = { meshes: [mesh] };
  const view = { root, pool: new Map([['house', { near: { publication: { previous: tier } } }]]) };
  const coverage = { required: new Map([['house', ['near', 'far']]]) };
  assert.deepEqual(settlementCoverageDraws(view, coverage), { meshes: [mesh], missing: 1 });
  assert.deepEqual(visibleSettlementDraws({ visible: true, children: [mesh, hidden, { ...mesh, count: 0 }] }), [mesh]);
});

test('settlement draw evidence separates static uploads, instances and material preparation', () => {
  const attribute = { isBufferAttribute: true, version: 3, updateRanges: [] };
  const manager = new Map([[attribute, { version: 3 }]]);
  const buffers = new Map([[attribute, { buffer: {} }]]);
  const renderer = { _attributes: manager, backend: { isWebGPUBackend: true,
    getBufferAttribute: a => a, has: a => buffers.has(a), get: a => buffers.get(a) } };
  const terrain = { renderer, drawPreparation: { settings: { enabled: true }, isMaterialReady: () => true } };
  const mesh = { material: {}, geometry: { attributes: { position: attribute } } };
  const read = () => settlementDrawEvidence(terrain, [mesh, mesh], 1);
  assert.equal(read().draws, 1);
  assert.equal(read().missingGroups, 1);
  assert.equal(read().geometryBuffersSubmitted, true);
  assert.equal(read().instanceBuffersSubmitted, null);
  assert.equal(read().materialsPrepared, true);
  manager.get(attribute).version--;
  assert.equal(read().geometryBuffersSubmitted, false);
});

test('camera cut holds input until the actual destination publishes despite ready collision', async () => {
  let now = 0, released = 0;
  const slot = { key: '-1:1', activeDescriptor: { key: '0:0' }, page: {}, mesh: { visible: true }, loading: true };
  const view = { worldPartition: { config: { enabled: true }, createTeleportSource: () => ({ release: () => released++ }) },
    worldStore: { tileSize: 2, chunkSize: 32 }, slots: [slot],
    floatingOrigin: { toRender: (x, z) => ({ x, z }) }, cutToCanonical() {}, updateFloatingOrigin: () => null };
  const player = { resetInput() {}, setPose() {}, getStatus: () => ({ collision: { ready: true } }) };
  const coordinator = new CameraCutCoordinator({ terrainView: view, playerController: player,
    viewModeController: { setMode() {} }, now: () => now, timeoutMs: 10,
    nextFrame: async () => { assert.equal(player.cutBlocked, true); now += 10; } });
  await assert.rejects(coordinator.cut({ x: -1, z: -65 }), /destination terrain preparation timed out/);
  assert.equal(released, 1);
  assert.equal(player.cutBlocked, true);
  coordinator.recoverIfReady();
  assert.equal(player.cutBlocked, true);
  slot.activeDescriptor = { key: '-1:1' };
  slot.loading = false;
  coordinator.recoverIfReady();
  assert.equal(player.cutBlocked, false);
  assert.equal((await coordinator.cut({ x: -1, z: -65 })).cancelled, false);
  assert.equal(released, 2);
});

test('scenery errors remain a readiness blocker even when every queue is empty', () => {
  const terrainView = { getStreamingStatus: () => ({ resident: 1, loading: 0, pendingCommits: 0, capacity: 1 }) };
  const playerController = { getStatus: () => ({ collision: { ready: true } }) };
  const surface = { getPreparationStatus: () => ({ ready: false, blockers: ['errors'], errors: ['failed'] }) };
  const result = readWorldReadiness({ terrainView, playerController, surface });
  assert.equal(result.ready, false);
  assert.equal(result.stages.assets, false);
  assert.ok(result.blockers.includes('scenery:errors'));
  assert.deepEqual(result.errors, ['failed']);
});
