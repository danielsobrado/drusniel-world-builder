import test from 'node:test';
import assert from 'node:assert/strict';
import { SettlementMaterialCanon } from '../src/editor/world/settlements/view/SettlementMaterialCanon.js';

function material(value, events) {
  return { type: 'test', roughness: value, dispose() { events.push(value); } };
}

test('material retirement visits only the owners claimed signatures', () => {
  const canon = new SettlementMaterialCanon(), disposed = [];
  for (let i = 0; i < 128; i++) canon.adopt(i, { roof: material(i, disposed) }, true);
  canon.adopt('shared', { roof: material(12, disposed), stone: material(0.5, disposed) }, true);
  disposed.length = 0;
  canon.release(12);
  assert.deepEqual(disposed, []);
  canon.release('shared');
  assert.deepEqual(disposed, [12, 0.5]);
  canon.release('shared');
  assert.equal(canon.entries.size, 127);
  assert.equal(canon.claims.size, 127);
  canon.clear();
  assert.equal(disposed.length, 129);
  assert.equal(canon.claims.size, 0);
});

test('adopting the same canonical object again does not dispose a live material', () => {
  const canon = new SettlementMaterialCanon(), disposed = [];
  const shared = material(1, disposed);
  canon.adopt('a', { roof: shared }, true);
  canon.adopt('b', { roof: shared }, true);
  assert.deepEqual(disposed, []);
  canon.release('a');
  assert.deepEqual(disposed, []);
  canon.release('b');
  assert.deepEqual(disposed, [1]);
});
