import test from 'node:test';
import assert from 'node:assert/strict';
import { StylizedTreeView } from '../src/editor/stylized/StylizedTreeView.js';

function fakeBatch(name) {
  return { batch: { mesh: { name, userData: {} } }, auxiliary: { mesh: { name: `${name}-aux`, userData: {} } } };
}

test('impostor batches go through draw preparation, also when they arrive before it exists', () => {
  const view = Object.create(StylizedTreeView.prototype);
  view.terrainView = { drawPreparation: null };
  const early = fakeBatch('early');
  view.impostorBatches = [early, null];

  view.prepareImpostorBatch(early);
  for (const mesh of [early.batch.mesh, early.auxiliary.mesh]) {
    assert.equal(mesh.userData.deferInitialPreparation, true);
    assert.equal(mesh.userData.skipWarmup, true);
  }

  const registered = [];
  // discover() ignores skipWarmup meshes, so the flags must be cleared before registering.
  view.terrainView.drawPreparation = {
    register: (mesh) => { assert.equal(mesh.userData.skipWarmup, false); registered.push(mesh.name); },
  };
  view.registerImpostorPreparation();
  const late = fakeBatch('late');
  view.prepareImpostorBatch(late);
  assert.deepEqual(registered, ['early', 'early-aux', 'late', 'late-aux']);
});
