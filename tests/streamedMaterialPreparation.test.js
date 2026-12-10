import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Mesh, PlaneGeometry, MeshBasicMaterial } from 'three/webgpu';
import { StreamedDrawPreparation } from '../src/render/preparation/StreamedDrawPreparation.js';
import { PerfQaHarness } from '../src/editor/performance/qa/PerfQaHarness.js';

test('a new material prepares in the real pass while its previous publication remains visible', () => {
  const scene = new Scene(), geometry = new PlaneGeometry();
  const original = new MeshBasicMaterial(), replacement = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, original); scene.add(mesh);
  let renders = 0;
  const preparation = new StreamedDrawPreparation({ scene, renderer: {},
    settings: { enabled: true, meshesPerFrame: 1 }, render: () => {
      renders++; assert.equal(mesh.material, replacement);
      assert.equal(mesh.geometry.drawRange.count, 0);
    } });
  preparation.markInitialScene();
  assert.equal(preparation.requestMaterial(mesh, replacement), true);
  preparation.flush(null, () => true); preparation.hidePending();
  assert.equal(renders, 0); assert.equal(mesh.visible, true); assert.equal(mesh.material, original);
  preparation.flush(null);
  assert.equal(renders, 1); assert.equal(mesh.material, original);
  assert.equal(preparation.isMaterialReady(mesh, original), true);
  assert.equal(preparation.isMaterialReady(mesh, replacement), true);
  assert.equal(preparation.requestMaterial(mesh, replacement), false);
  preparation.dispose(); geometry.dispose(); original.dispose(); replacement.dispose();
});

test('the public QA recording state follows phase changes without replacing the API', () => {
  const before = globalThis.window;
  globalThis.window = {};
  try {
    const harness = Object.create(PerfQaHarness.prototype);
    Object.assign(harness, { status: 'running', phaseIndex: 0, plan: { phases: [{ record: false }, { record: true }] } });
    harness.publishApi();
    const api = window.__perfQa;
    assert.equal(api.recording, false);
    harness.phaseIndex = 1; assert.equal(api.recording, true);
    harness.status = 'done'; assert.equal(api.recording, false);
  } finally {
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
});


test('auxiliary rendering withholds unprepared draws and preserves ready fallback visibility', () => {
  const scene = new Scene(), geometry = new PlaneGeometry(), material = new MeshBasicMaterial();
  const replacement = new MeshBasicMaterial();
  const fallback = new Mesh(geometry, material), fresh = new Mesh(geometry, material);
  scene.add(fallback);
  const preparation = new StreamedDrawPreparation({ scene, renderer: {}, settings: { enabled: true, meshesPerFrame: 1 } });
  preparation.markInitialScene();
  preparation.requestMaterial(fallback, replacement);
  scene.add(fresh);
  preparation.register(fresh);
  try {
    assert.throws(() => preparation.withPendingDrawsHidden(() => {
      assert.equal(fallback.visible, true);
      assert.equal(fresh.visible, false);
      throw new Error('capture failure');
    }), /capture failure/);
    assert.equal(fresh.visible, true);
    assert.equal(fallback.visible, true);
  } finally { preparation.dispose(); geometry.dispose(); material.dispose(); replacement.dispose(); }
});

test('a draw that fails to prepare is released from the priority sets', () => {
  const scene = new Scene(), geometry = new PlaneGeometry(), material = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, material); scene.add(mesh);
  const warn = console.warn; console.warn = () => {};
  const preparation = new StreamedDrawPreparation({ scene, renderer: {},
    settings: { enabled: true, meshesPerFrame: 1 }, render: () => { throw new Error('shader failure'); } });
  try {
    preparation.register(mesh, { priority: 'speculative' });
    preparation.setPriority(mesh, preparation.priorityOf(mesh));
    preparation.critical.add(mesh);
    preparation.flush(null);
    assert.equal(preparation.pending.has(mesh), false);
    assert.equal(preparation.isMaterialReady(mesh, material), true);
    assert.equal(preparation.critical.has(mesh) || preparation.speculative.has(mesh), false);
  } finally {
    console.warn = warn;
    preparation.dispose(); geometry.dispose(); material.dispose();
  }
});
