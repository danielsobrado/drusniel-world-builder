import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requiredVariantKeys,
  StylizedVariantResidency,
  variantKey,
} from '../src/editor/stylized/StylizedVariantResidency.js';

const DEFINITIONS = [
  { scene: '/assets/rocks/generic.glb' },
  { id: 'desert-rock', scene: '/assets/rocks/desert.glb', tileIds: [1, 2] },
  { id: 'tundra-rock', scene: '/assets/rocks/tundra.glb', tileIds: [11] },
];

/**
 * A terrain whose tiles are decided by chunk column, so a scan window's contents
 * follow directly from where the focus chunk is.
 */
function createTerrainView({ chunkSize = 16, tileForChunkX = () => 1 } = {}) {
  return {
    focusChunkKey: '0:0',
    focusChunk: { chunkX: 0, chunkZ: 0 },
    worldStore: { chunkSize },
    tileMap: {
      get: (cellX) => tileForChunkX(Math.floor(cellX / chunkSize)),
    },
  };
}

function createLayer({ id = 'rocks', definitions = DEFINITIONS, residentRadius = 2 } = {}) {
  const applied = [];
  const acquired = [];
  return {
    applied,
    acquired,
    layer: {
      id,
      paletteLayerId: id,
      definitions,
      residentRadius,
      acquire: async (scene) => {
        acquired.push(scene);
        return { scene };
      },
      apply: (variants) => applied.push(...variants.map(({ definition }) => variantKey(definition))),
    },
  };
}

test('variant keys prefer the authored id over the scene path', () => {
  assert.equal(variantKey({ scene: '/a.glb' }), '/a.glb');
  assert.equal(variantKey({ id: 'oak', scene: '/a.glb' }), 'oak');
});

test('variants without tileIds are required everywhere', () => {
  const required = requiredVariantKeys({ definitions: DEFINITIONS, tileIds: new Set([7]) });
  assert.deepEqual([...required], ['/assets/rocks/generic.glb']);
});

test('a variant is required once one of its biomes is in range', () => {
  const required = requiredVariantKeys({ definitions: DEFINITIONS, tileIds: new Set([2, 7]) });
  assert.ok(required.has('desert-rock'));
  assert.ok(!required.has('tundra-rock'));
});

test('a palette pin requires the variant even outside its authored biomes', () => {
  const required = requiredVariantKeys({
    definitions: DEFINITIONS,
    tileIds: new Set([7]),
    pinnedKeys: new Set(['tundra-rock']),
  });
  assert.ok(required.has('tundra-rock'));
});

test('only the variants near the focus are queued', async () => {
  // Desert (tile 2) occupies chunk column 3 onwards; tundra (11) starts at 40.
  const terrainView = createTerrainView({
    tileForChunkX: (chunkX) => {
      if (chunkX >= 40) return 11;
      if (chunkX >= 3) return 2;
      return 7;
    },
  });
  const { layer, applied } = createLayer();
  const residency = new StylizedVariantResidency({
    terrainView,
    layers: [layer],
    prefetchChunks: 2,
    rescanIntervalMs: 0,
  });

  residency.update(0);
  await Promise.resolve();
  await Promise.resolve();
  // One install per frame, so two frames to drain both.
  residency.update(1);
  residency.update(2);
  // The generic rock is always required; the desert rock is three chunks away,
  // inside the radius-4 prefetch window.
  assert.deepEqual(applied.sort(), ['/assets/rocks/generic.glb', 'desert-rock']);
  assert.ok(!applied.includes('tundra-rock'));
});

test('approaching a new biome pulls its variant in', async () => {
  const terrainView = createTerrainView({
    tileForChunkX: (chunkX) => (chunkX >= 40 ? 11 : 7),
  });
  const { layer, applied } = createLayer();
  const residency = new StylizedVariantResidency({
    terrainView,
    layers: [layer],
    prefetchChunks: 2,
    rescanIntervalMs: 0,
  });

  residency.update(0);
  await Promise.resolve();
  residency.update(1);
  assert.ok(!applied.includes('tundra-rock'));

  terrainView.focusChunk = { chunkX: 38, chunkZ: 0 };
  terrainView.focusChunkKey = '38:0';
  residency.update(2);
  await Promise.resolve();
  residency.update(3);
  assert.ok(applied.includes('tundra-rock'));
});

test('prioritized residency abandons a biome request and promotes the new nearby demand', async () => {
  const terrainView = createTerrainView({ tileForChunkX: (x) => x >= 30 ? 11 : x >= 3 ? 2 : 7 });
  const { layer } = createLayer({ definitions: DEFINITIONS.slice(1) });
  const events = [];
  layer.acquireLease = (scene, priority) => {
    events.push([scene, priority]);
    let cancel;
    const ready = new Promise((_, reject) => { cancel = reject; });
    return {
      ready,
      promote: (next) => events.push([scene, next]),
      release: () => { events.push([scene, 'release']); cancel(new Error('cancelled')); },
    };
  };
  const residency = new StylizedVariantResidency({ terrainView, layers: [layer], manageRequests: true });
  try {
    residency.update(0);
    terrainView.focusChunk = { chunkX: 3, chunkZ: 0 };
    residency.update(1);
    terrainView.focusChunk = { chunkX: 40, chunkZ: 0 };
    residency.update(2);
    await Promise.resolve();
    assert.deepEqual(events, [
      ['/assets/rocks/desert.glb', 'low'],
      ['/assets/rocks/desert.glb', 'high'],
      ['/assets/rocks/desert.glb', 'release'],
      ['/assets/rocks/tundra.glb', 'high'],
    ]);
    assert.deepEqual(residency.getPreparationStatus().errors, []);
  } finally {
    residency.dispose();
  }
});

test('installs are capped per frame so an arriving batch cannot hitch', async () => {
  const terrainView = createTerrainView({ tileForChunkX: () => 2 });
  const { layer, applied } = createLayer();
  const residency = new StylizedVariantResidency({
    terrainView,
    layers: [layer],
    prefetchChunks: 2,
    appliesPerFrame: 1,
    rescanIntervalMs: 0,
  });

  residency.update(0);
  await Promise.resolve();
  await Promise.resolve();
  residency.update(1);
  assert.equal(applied.length, 1);
  residency.update(2);
  assert.equal(applied.length, 2);
});

test('an install still advances a step each frame when the shared budget is spent', async () => {
  const terrainView = createTerrainView({ tileForChunkX: () => 7 });
  const { layer } = createLayer({ definitions: [{ scene: '/assets/rocks/generic.glb' }] });
  let steps = 0;
  layer.apply = function* () { for (let unit = 0; unit < 3; unit += 1) { steps += 1; yield; } return []; };
  const residency = new StylizedVariantResidency({ terrainView, layers: [layer], rescanIntervalMs: 0 });
  const exhausted = () => true;

  // Spent from the first frame: the biome scan and the install each still take a step a
  // frame, so the variant lands in a bounded number of frames rather than starving.
  let frame = 0;
  for (; frame < 60 && steps < 3; frame += 1) {
    residency.update(frame, exhausted);
    await Promise.resolve();
    await Promise.resolve();
  }
  assert.equal(steps, 3);
  assert.ok(frame <= 40, `installed after ${frame} frames`);
  residency.update(frame, exhausted);
  // Published; with rescanIntervalMs 0 a fresh scan is always in flight, so not `pending`.
  assert.equal(residency.activeApply, null);
  assert.equal(residency.pendingApplies.length, 0);
});

test('a refresh scan of the settled window is not pending preparation; a new window is', async () => {
  const terrainView = createTerrainView({ tileForChunkX: () => 7 });
  const { layer } = createLayer({ definitions: [{ scene: '/assets/rocks/generic.glb' }] });
  const residency = new StylizedVariantResidency({ terrainView, layers: [layer], rescanIntervalMs: 0 });
  const exhausted = () => true;
  let frame = 0;
  for (; frame < 80 && (residency.lastScanKey === null || residency.getLayerState('rocks').pending > 0); frame += 1) {
    residency.update(frame, exhausted);
    await Promise.resolve();
    await Promise.resolve();
  }
  residency.update(frame++, exhausted);
  // Under a spent budget the refresh spans frames; it found nothing to do, so the layer stays prepared.
  assert.ok(residency.scanJob, 'refresh scan in flight');
  assert.equal(residency.scanJob.key, residency.lastScanKey);
  assert.equal(residency.getPreparationStatus().pending, 0);

  terrainView.focusChunk = { chunkX: 9, chunkZ: 0 };
  terrainView.focusChunkKey = '9:0';
  const newWindowScan = () => residency.scanJob && residency.scanJob.key !== residency.lastScanKey;
  for (let step = 0; step < 80 && !newWindowScan(); step += 1) residency.update(frame++, exhausted);
  assert.ok(residency.scanJob && residency.scanJob.key !== residency.lastScanKey, 'scan of the new window in flight');
  assert.equal(residency.getPreparationStatus().pending, 1);
});

test('a variant is requested once, and a failed one is not retried', async () => {
  const terrainView = createTerrainView({ tileForChunkX: () => 7 });
  const { layer, acquired } = createLayer({ definitions: [DEFINITIONS[0]] });
  layer.acquire = async (scene) => {
    acquired.push(scene);
    throw new Error('missing');
  };
  const residency = new StylizedVariantResidency({
    terrainView,
    layers: [layer],
    rescanIntervalMs: 0,
  });

  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    residency.update(0);
    await Promise.resolve();
    await Promise.resolve();
    residency.update(1);
    await Promise.resolve();
    residency.update(2);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(acquired.length, 1);
  assert.equal(warnings.length, 1);
});


test('synchronous acquisition failure does not strand the variant load slot', () => {
  const terrainView = createTerrainView({ tileForChunkX: () => 7 });
  const { layer } = createLayer({ definitions: [DEFINITIONS[0]] });
  layer.acquireLease = () => { throw new Error('fixture acquisition failure'); };
  const residency = new StylizedVariantResidency({ terrainView, layers: [layer], manageRequests: true });
  try {
    residency.update(0);
    assert.equal(residency.inFlight, 0);
    assert.equal(residency.inFlightIds.size, 0);
    assert.equal(residency.getPreparationStatus().pending, 0);
    assert.equal(residency.getPreparationStatus().errors.length, 1);
  } finally { residency.dispose(); }
});

test('a rejected custom lease is retired exactly once', async () => {
  const terrainView = createTerrainView({ tileForChunkX: () => 7 });
  const { layer } = createLayer({ definitions: [DEFINITIONS[0]] });
  let releases = 0;
  layer.acquireLease = () => ({ ready: Promise.reject(new Error('fixture rejection')),
    release: () => { releases++; }, promote() {} });
  const residency = new StylizedVariantResidency({ terrainView, layers: [layer], manageRequests: true });
  try {
    residency.update(0);
    await Promise.resolve();
    assert.equal(residency.inFlight, 0);
    assert.equal(residency.getPreparationStatus().errors.length, 1);
    assert.equal(releases, 1);
  } finally { residency.dispose(); }
  assert.equal(releases, 1);
});

test('a model the server does not have is absent, not an error, only when absence is optional', async () => {
  const notFound = Object.assign(new Error('fetch responded with 404'), { response: { status: 404 } });
  for (const absentIsOptional of [true, false]) {
    const terrainView = createTerrainView({ tileForChunkX: () => 7 });
    const { layer } = createLayer({ definitions: [DEFINITIONS[0]] });
    layer.acquire = async () => { throw notFound; };
    const residency = new StylizedVariantResidency({ terrainView, layers: [layer], absentIsOptional });
    try {
      residency.update(0);
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
      const status = residency.getPreparationStatus();
      const state = residency.getLayerState('rocks');
      if (absentIsOptional) {
        assert.deepEqual(status.errors, []);
        assert.equal(status.absent.length, 1);
        assert.equal(state.ready, true);
        assert.equal(state.absent.length, 1);
      } else {
        assert.equal(status.errors.length, 1, 'a production build keeps a missing model an error');
        assert.equal(state.ready, false);
      }
    } finally { residency.dispose(); }
  }
});

test('a boosted load fetches more at once and installs all that fit the budget; play keeps its caps', async () => {
  const definitions = Array.from({ length: 8 }, (_, i) => ({ scene: `/assets/rocks/${i}.glb` }));
  for (const loading of [true, false]) {
    const { layer, applied, acquired } = createLayer({ definitions });
    const residency = new StylizedVariantResidency({ terrainView: createTerrainView(), layers: [layer], isLoading: () => loading });
    residency.rescan();
    assert.equal(residency.layerPending('rocks'), true);
    assert.equal(residency.layerPending('bushes'), false);
    residency.pumpLoads();
    assert.equal(acquired.length, loading ? 6 : 2);
    await new Promise(resolve => setImmediate(resolve));
    residency.pumpApplies();
    assert.equal(applied.length, loading ? 6 : 1);
    residency.pumpLoads();
    await new Promise(resolve => setImmediate(resolve));
    if (!loading) continue;
    residency.pumpApplies();
    assert.equal(applied.length, 8);
    assert.equal(residency.layerPending('rocks'), false);
  }
});

test('a layer scatters after its variants during a load, and right away in play', async () => {
  const { createSceneryConsumers } = await import('../src/editor/stylized/SceneryWorkScheduler.js');
  const { StylizedSurfaceView } = await import('../src/editor/stylized/StylizedSurfaceViewBase.js');
  let loading = true, pending = true;
  const surface = { awaitingVariants: StylizedSurfaceView.prototype.awaitingVariants, isLoading: () => loading,
    variantResidency: { layerPending: id => pending && id === 'bushes' }, bushView: { variantLayerId: 'bushes' }, treeView: {} };
  const consumers = createSceneryConsumers(surface);
  assert.equal(consumers.bush.blocked(), true);
  assert.equal(consumers.tree.blocked(), false, 'a layer without variants never waits');
  pending = false;
  assert.equal(consumers.bush.blocked(), false);
  pending = true; loading = false;
  assert.equal(consumers.bush.blocked(), false);
});
