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
  assert.equal(early.batch.mesh.userData.deferInitialPreparation, true);
  assert.equal(early.auxiliary.mesh.userData.deferInitialPreparation, true);

  const registered = [];
  view.terrainView.drawPreparation = { register: (mesh) => registered.push(mesh.name) };
  view.registerImpostorPreparation();
  const late = fakeBatch('late');
  view.prepareImpostorBatch(late);
  assert.deepEqual(registered, ['early', 'early-aux', 'late', 'late-aux']);
});
