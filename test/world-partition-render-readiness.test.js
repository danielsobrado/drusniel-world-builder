import test from 'node:test';
import assert from 'node:assert/strict';
import { terrainRenderReadiness } from '../src/world-partition/providers/TerrainRenderReadiness.js';
import { TerrainCellProvider } from '../src/world-partition/providers/TerrainCellProvider.js';
import { WorldPartitionManager } from '../src/world-partition/WorldPartitionManager.js';
import { CELL_STATE } from '../src/world-partition/CellRecord.js';
import { PREDICTION_POLICY } from '../src/world-partition/CellPriority.js';
import { STREAMING_SOURCE_TYPE } from '../src/world-partition/StreamingSourceTracker.js';

function fixture() {
  const cell = { key: '0:0', cx: 0, cz: 0 };
  const material = {};
  const tileTexture = { version: 2 };
  const surfaceMaskTexture = { version: 3 };
  const heightTexture = { version: 4 };
  const page = { revision: 5 };
  const slot = { key: cell.key, activeDescriptor: cell, mesh: { visible: true, material },
    desiredMaterial: material, page, pageRevision: 5, loading: false,
    tileTexture, surfaceMaskTexture, heightTexture };
  const textures = new Map([tileTexture, surfaceMaskTexture, heightTexture].map(t => [t, { version: t.version }]));
  const prep = { settings: { enabled: true }, isMaterialReady: () => true, bypassedVariants: new Map() };
  const view = { slots: [slot], drawPreparation: prep, renderer: { _textures: textures } };
  return { cell, slot, view, textures, prep, page };
}

test('terrain requires the current published page, prepared material and submitted texture versions', () => {
  const { cell, slot, view, textures, prep, page } = fixture();
  assert.equal(terrainRenderReadiness(view, cell, page).ready, true);
  slot.activeDescriptor = { key: '1:0' };
  assert.equal(terrainRenderReadiness(view, cell, page).reason, 'terrain-not-published');
  slot.activeDescriptor = cell;
  slot.pageRevision--;
  assert.equal(terrainRenderReadiness(view, cell, page).reason, 'terrain-stale-page');
  slot.pageRevision++;
  slot.desiredMaterial = {};
  assert.equal(terrainRenderReadiness(view, cell, page).reason, 'terrain-material-pending');
  slot.desiredMaterial = slot.mesh.material;
  prep.bypassedVariants.set(slot.mesh, new Set([slot.mesh.material]));
  assert.equal(terrainRenderReadiness(view, cell, page).ready, null);
  prep.bypassedVariants.clear();
  textures.get(slot.heightTexture).version--;
  assert.equal(terrainRenderReadiness(view, cell, page).reason, 'terrain-upload-pending');
  textures.get(slot.heightTexture).version++;
  assert.equal(terrainRenderReadiness(view, cell, page).ready, true);
  view.renderer._textures = null;
  assert.equal(terrainRenderReadiness(view, cell, page).reason, 'terrain-upload-unverified');
  assert.equal(terrainRenderReadiness(view, cell, page).ready, null);
  prep.settings.enabled = false;
  assert.equal(terrainRenderReadiness(view, cell, page).ready, null);
});

test('eviction cannot cancel terrain still owned by a retained visible slot', () => {
  const { cell, slot, view } = fixture();
  slot.key = '1:0';
  let cancelled = 0;
  const provider = new TerrainCellProvider({ terrainView: view, worldStore: { cancelChunk: () => cancelled++ } });
  provider.evictCell(cell);
  assert.equal(cancelled, 0);
  slot.activeDescriptor = null;
  provider.evictCell(cell);
  assert.equal(cancelled, 1);
});

function managerFixture() {
  const manager = new WorldPartitionManager({ cellSizeMeters: 64, invertZ: false,
    config: { residency: { safetyRadiusCells: 0, retentionRadiusCells: 0, retentionMs: 0 },
      prediction: { policy: PREDICTION_POLICY.RADIUS_ONLY } } });
  const source = (x, now) => manager.upsertSource({ id: 'primary', type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x, z: 32 }, safetyRadius: 0 }, now);
  let now = 0;
  const frame = async () => {
    now += 16;
    manager.update({ now, budgetMs: 100, maxGpuCommits: 10 });
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  return { manager, source, frame };
}

test('cell activation waits for actual renderer evidence and rechecks it on the fast path', async () => {
  const { manager, source, frame } = managerFixture();
  let ready = false;
  let activated = 0;
  manager.registerProvider({ id: 'terrain', loadCell: async () => ({ payload: {} }),
    getRenderReadiness: () => ({ ready, reason: ready ? 'ready' : 'pending' }),
    activateCell: () => activated++ });
  manager.registerProvider({ id: 'legacy', loadCell: async () => ({ payload: {} }),
    getRenderReadiness: () => ({ ready: null, reason: 'unverified' }) });
  source(32, 0);
  for (let i = 0; i < 5; i++) await frame();
  assert.equal(manager.getCell(0, 0).state, CELL_STATE.CPU_READY);
  assert.equal(manager.areCellsReady(['0:0']), false);
  assert.equal(activated, 0);
  ready = true;
  for (let i = 0; i < 3; i++) await frame();
  assert.equal(manager.getCell(0, 0).state, CELL_STATE.ACTIVE);
  assert.equal(activated, 1);
  assert.equal(manager.areCellsReady(['0:0']), true);
  assert.equal(manager.getCellRenderReadiness('0:0').verified, false);
  assert.equal(manager.areCellsReady(['0:0'], { requireVerified: true }), false);
  assert.equal(manager.getCellRenderReadiness('0:0').providers.legacy.ready, null);
  ready = false;
  assert.equal(manager.areCellsReady(['0:0']), false);
  manager.dispose();
});

test('recreating an evicted cell never reuses its earlier task generation', async () => {
  const { manager, source, frame } = managerFixture();
  manager.registerProvider({ id: 'terrain', loadCell: async () => ({ payload: {} }),
    getRenderReadiness: () => ({ ready: false }) });
  source(32, 0);
  for (let i = 0; i < 3; i++) await frame();
  const before = manager.getCell(0, 0).generation;
  source(6400, 100);
  for (let i = 0; i < 3; i++) await frame();
  assert.equal(manager.getCell(0, 0), null);
  source(32, 200);
  for (let i = 0; i < 3; i++) await frame();
  assert.ok(manager.getCell(0, 0).generation > before);
  manager.dispose();
});
