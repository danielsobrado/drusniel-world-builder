import assert from 'node:assert/strict';
import test from 'node:test';
import { isPinnedThree } from '../src/render/pinnedThree.js';
import { classifyPipelineCreation } from '../src/render/RendererCreationDiagnostics.js';
import { isPreparingDraws, withPreparationFrame } from '../src/render/preparation/DrawPreparation.js';

test('preparation adapters are pinned to the Three revision they patch', () => {
  // AsyncRenderPipelines, withPreparationFrame and the staged uploads reach into its internals.
  // On an upgrade, re-check them (and whether compileAsync now prepares shadow pipelines) before moving this pin.
  assert.ok(isPinnedThree);
});

test('only a pipeline compiled synchronously outside preparation is a miss', () => {
  const object = {}, material = {};
  object.material = material;
  const preparation = { settings: { enabled: true }, preparedVariants: new WeakMap([[object, new WeakSet([material])]]),
    bypassedVariants: new WeakMap(), pending: new Set() };
  assert.equal(classifyPipelineCreation({ promises: [], preparing: false, object, preparation }).kind, 'async');
  assert.equal(classifyPipelineCreation({ promises: null, preparing: true, object, preparation }).kind, 'preparationSync');
  assert.deepEqual(classifyPipelineCreation({ promises: null, preparing: false, object, preparation }),
    { kind: 'gameplaySync', reason: 'preparedElsewhere' });
  const other = { material: {} };
  assert.equal(classifyPipelineCreation({ promises: null, preparing: false, object: other, preparation }).reason, 'unrequested');
  preparation.pending.add(other);
  assert.equal(classifyPipelineCreation({ promises: null, preparing: false, object: other, preparation }).reason, 'late');
  assert.equal(classifyPipelineCreation({ promises: null, preparing: false, object, preparation: null }).reason, 'preparationOff');
});

test('preparation depth covers the render and unwinds on throw', () => {
  assert.ok(!isPreparingDraws());
  assert.ok(withPreparationFrame({}, null, () => isPreparingDraws()));
  assert.throws(() => withPreparationFrame({}, null, () => { throw new Error('x'); }));
  assert.ok(!isPreparingDraws());
});

test('critical draws rank before visible-soon ones, speculative last, and speculative never holds readiness', async () => {
  const { Scene, Mesh, PlaneGeometry, MeshBasicMaterial } = await import('three/webgpu');
  const { StreamedDrawPreparation } = await import('../src/render/preparation/StreamedDrawPreparation.js');
  const { DRAW_PRIORITY } = await import('../src/render/preparation/DrawPreparationPriority.js');
  const scene = new Scene(), geometry = new PlaneGeometry(), material = new MeshBasicMaterial();
  const [soon, critical, speculative] = [0, 1, 2].map(() => { const mesh = new Mesh(geometry, new MeshBasicMaterial()); scene.add(mesh); return mesh; });
  const preparation = new StreamedDrawPreparation({ scene, renderer: {}, settings: { enabled: true, meshesPerFrame: 4 }, render: () => {} });
  try {
    preparation.requestMaterial(speculative, material, DRAW_PRIORITY.SPECULATIVE);
    preparation.requestMaterial(soon, material);
    preparation.requestMaterial(critical, material, DRAW_PRIORITY.CRITICAL);
    assert.equal(preparation.requiredPending, 2);
    const order = [...preparation.priority.ordered(preparation.pending, () => false, mesh => preparation.priorityOf(mesh))];
    assert.ok(order[0] === critical && order[1] === soon && order[2] === speculative);
    // Something now waiting on the speculative draw promotes it; a later speculative request never demotes.
    preparation.requestMaterial(speculative, new MeshBasicMaterial());
    preparation.setPriority(speculative, DRAW_PRIORITY.SPECULATIVE);
    assert.equal(preparation.requiredPending, 3);
    preparation.cancel(critical);
    assert.ok(!preparation.critical.has(critical));
  } finally { preparation.dispose(); geometry.dispose(); material.dispose(); }
});

test('draw families drop slot and prototype indices', async () => {
  const { drawFamily } = await import('../src/render/preparation/DrawFamily.js');
  assert.equal(drawFamily({ name: 'stylized-pine-near-3' }), 'stylized-pine-near');
  assert.equal(drawFamily({ name: 'stylized-flowers-12' }), 'stylized-flowers');
  assert.equal(drawFamily({ name: '', material: { type: 'MeshStandardNodeMaterial' } }), 'unnamed#MeshStandardNodeMaterial');
});

test('the warm list ranks cold first uses and unrequested misses, bounded and rewritten in place', async () => {
  const { selectWarmFamilies, writeWarmFamilies } = await import('../scripts/lib/precacheManifest.mjs');
  const selected = selectWarmFamilies([
    { 'drawFirstUse:stylized-pine-near:cold': 2, 'drawFirstUse:stylized-rock-near:warm': 9,
      'renderPipelineMiss:waterReflectionCube0:face2:stylized-bush-near:unrequested': 1 },
    { 'renderPipelineMiss:canvas:stylized-bush-near:unrequested': 2, 'renderPipelineMiss:ShadowMap:stylized-pine-near:preparedElsewhere': 5,
      'drawFirstUse:stylized-flowers:cold': 1 },
  ], { minUses: 2, max: 8 });
  assert.deepEqual(selected, [{ family: 'stylized-bush-near', uses: 3 }, { family: 'stylized-pine-near', uses: 2 }]);
  assert.equal(selectWarmFamilies([{ 'drawFirstUse:a:cold': 5, 'drawFirstUse:b:cold': 4 }], { max: 1 }).length, 1);
  const yaml = 'drawPreparation:\n  # keep me\n  warmFamilies: []\n  warmLeases: 2\n';
  assert.equal(writeWarmFamilies(yaml, ['a', 'b']), 'drawPreparation:\n  # keep me\n  warmFamilies: ["a", "b"]\n  warmLeases: 2\n');
  assert.throws(() => writeWarmFamilies('x: 1\n', ['a']));
});

test('deferred warmup leases only listed dormant families, bounded, and releases on ready or timeout', async () => {
  const { DeferredDrawWarmup } = await import('../src/render/preparation/DeferredDrawWarmup.js');
  const { DRAW_PRIORITY } = await import('../src/render/preparation/DrawPreparationPriority.js');
  const mesh = (name, deferred = true) => ({ isMesh: true, name, parent: {}, material: {}, userData: { deferInitialPreparation: deferred } });
  const listed = [mesh('stylized-pine-near-0'), mesh('stylized-pine-near-1'), mesh('stylized-pine-near-2')];
  const objects = [...listed, mesh('stylized-rock-near-0'), mesh('stylized-pine-near-9', false)];
  const leases = [], registered = [];
  let clock = 0;
  const preparation = { settings: { enabled: true }, isMaterialReady: () => false,
    acquireInitialInstanceHandoff: (target, priority) => {
      assert.equal(priority, DRAW_PRIORITY.SPECULATIVE);
      if (target === listed[2]) return null;
      const lease = { target, done: false, released: false, timeoutMs: 1, ready: () => lease.done, release: () => { lease.released = true; } };
      leases.push(lease); return lease;
    },
    register: (target, options) => registered.push([target, options.priority]) };
  const warmup = new DeferredDrawWarmup({ scene: { traverse: visit => objects.forEach(visit) }, preparation,
    families: ['stylized-pine-near'], maxLeases: 1, timeoutMs: 100, now: () => clock });
  warmup.start();
  assert.equal(warmup.queue.length, 3);
  warmup.update();
  assert.equal(leases.length, 1);
  leases[0].done = true; warmup.update();
  assert.ok(leases[0].released); assert.equal(leases.length, 2);
  clock = 1000; warmup.update();
  assert.ok(leases[1].released, 'a timed-out lease is released');
  assert.deepEqual(registered, [[listed[2], DRAW_PRIORITY.SPECULATIVE]]);
  warmup.dispose();
});

test('exploration config validates the warm list', async () => {
  const { resolveExplorationConfig } = await import('../src/editor/exploration/ExplorationConfig.js');
  assert.deepEqual(resolveExplorationConfig({}).drawPreparation.warmFamilies, []);
  assert.throws(() => resolveExplorationConfig({ drawPreparation: { warmFamilies: [3] } }));
});
