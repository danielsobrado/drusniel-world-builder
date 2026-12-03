import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { GpuVoxelWorld } from '../src/editor/voxel/GpuVoxelWorld.js';
import { VoxelStampStore } from '../src/editor/voxel/VoxelStampStore.js';
import { createVoxelWorldLayout } from '../src/editor/voxel/VoxelWorldLayout.js';

const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8'));
const STAMP = { operation: 'subtract', center: [0, 7, 0], radius: 2, strength: 1, smoothness: 0.5 };
const settle = () => new Promise(resolve => setImmediate(resolve));

/** A real world whose chunks record what they are asked to do; `hold` stops each one mid-creation. */
function fixture({ visible = false, webgpu = true, hold = null } = {}) {
  const layout = createVoxelWorldLayout({ ...config.voxelPrototype, visible }, config.map);
  const stampStore = new VoxelStampStore({ cells: [0, layout.totalCellsY, 0], maxStamps: 8, unboundedXZ: true });
  const terrainView = { renderer: { backend: { isWebGPUBackend: webgpu } }, getCanonicalHeight: () => 0,
    floatingOrigin: { getState: () => ({ x: 0, z: 0 }), toRender: (x, z) => ({ x, z }) } };
  const world = new GpuVoxelWorld({ terrainView, layout, stampStore });
  const log = { created: [], rebuilt: [], shown: 0 };
  for (const { chunk } of world.slots) {
    if (!webgpu) continue; // The real check must report an unsupported renderer.
    chunk.initialize = async () => {
      log.created.push(chunk.stamps.length);
      await hold;
      chunk.statusCode = 'ready';
    };
    chunk.setStamps = async stamps => {
      assert.equal(chunk.statusCode, 'ready', 'a chunk must not be rebuilt before it is created');
      chunk.stamps = stamps;
      log.rebuilt.push(stamps.length);
    };
    chunk.setVisible = value => { log.shown += Number(value); };
  }
  return { world, stampStore, layout, log };
}

test('hidden chunks are not created until they are shown, at the latest focus with the latest stamps', async () => {
  const { world, stampStore, layout, log } = fixture();
  const status = await world.initialize();
  assert.equal(status.code, 'idle');
  assert.equal(status.visible, false);
  stampStore.add(STAMP);
  const far = { x: layout.chunkCellsX * layout.voxelSize * 5, z: 0 };
  world.update(far);
  world.update({ x: 0, z: 0 });
  assert.equal(world.setVisible(false), false);
  assert.deepEqual(log, { created: [], rebuilt: [], shown: 0 });

  assert.equal(world.toggle(), true);
  await settle();
  assert.equal(world.getStatus().code, 'ready');
  assert.deepEqual(world.getStatus().focusChunk, [0, 0]);
  assert.equal(log.created.length, layout.slotCount);
  assert.ok(log.created.some(count => count === 1), 'the stamp made while hidden is included');
  assert.equal(log.shown, layout.slotCount);
  assert.deepEqual(log.rebuilt, [], 'nothing changed during creation, so nothing is built twice');
  world.dispose();
});

test('moves and stamps made while the chunks are being created are applied afterwards', async () => {
  let release;
  const { world, stampStore, layout, log } = fixture({ hold: new Promise(resolve => { release = resolve; }) });
  await world.initialize();
  world.update({ x: 0, z: 0 });
  world.toggle();
  await settle();
  assert.equal(world.getStatus().code, 'pending');
  stampStore.add(STAMP);
  const far = { x: layout.chunkCellsX * layout.voxelSize * 5, z: 0 };
  world.update(far);
  assert.deepEqual(log.rebuilt, []);
  release();
  await settle();
  assert.ok(log.rebuilt.some(count => count === 1), 'the stamp made during creation is applied');
  const rebuilt = log.rebuilt.length;
  world.update(far);
  assert.notDeepEqual(world.getStatus().focusChunk, [0, 0]);
  assert.ok(log.rebuilt.length > rebuilt, 'the move made during creation is applied');
  world.dispose();
});

test('chunks that start visible are created at startup, and unsupported renderers still say so', async () => {
  const visible = fixture({ visible: true });
  assert.equal((await visible.world.initialize()).code, 'ready');
  assert.equal(visible.log.created.length, visible.layout.slotCount);
  const unsupported = fixture({ webgpu: false });
  assert.equal((await unsupported.world.initialize()).code, 'unsupported');
  assert.equal(unsupported.world.toggle(), false);
  visible.world.dispose();
  unsupported.world.dispose();
});

test('returning to the resident focus cancels a move queued during voxel creation', async (t) => {
  let release;
  const { world, layout, log } = fixture({ hold: new Promise(resolve => { release = resolve; }) });
  t.after(() => world.dispose());
  const start = { x: 0, z: 0 };
  const far = { x: layout.chunkCellsX * layout.voxelSize * 5, z: 0 };
  world.toggle();
  world.update(far);
  world.update(start);
  release();
  await world.initialize();

  world.update(start);
  assert.deepEqual(world.getStatus().focusChunk, [0, 0]);
  assert.deepEqual(log.rebuilt, []);
});
