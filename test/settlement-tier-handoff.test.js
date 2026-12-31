import test from 'node:test';
import assert from 'node:assert/strict';
import { SettlementPrototypePool } from '../src/editor/world/settlements/view/SettlementPrototypePool.js';
import { StreetWait } from '../src/editor/world/settlements/view/TownDemand.js';

test('a shared shell stays live until all street meshes publish and pruning invalidates late work', () => {
  const released = [];
  const pool = Object.assign(Object.create(SettlementPrototypePool.prototype), {
    entries: new Map(), queue: [], promoting: new Set(), streetWait: new StreetWait(),
    uncompiled: [], unrevealed: [], publications: { advance() {}, release(tier) { released.push(tier); } },
    canon: { release() {} }, instanceMaterials: new Map(),
  });
  const source = { kind: 'house' };
  const entry = pool.request('same', source, 300, 1, false, 1);
  assert.equal(pool.take(() => true), entry);
  const shell = entry.far = {};
  entry.state = 'ready';
  pool.request('same', source, 60, 2, true, 2);
  pool.request('same', source, 80, 3, true, 2);
  assert.equal(pool.queue.length, 1);
  const street = pool.take(() => true);
  assert.equal(street.capacity, 3);
  const near = { meshes: [{ userData: { published: true } }, { userData: {} }] };
  pool.complete(street, () => { street.near = near; });
  assert.equal(pool.reveal(1), false);
  assert.equal(entry.near, null);
  assert.equal(entry.far, shell);
  near.meshes[1].userData.published = true;
  assert.equal(pool.reveal(1), true);
  assert.equal(entry.near, near);
  assert.equal(entry.far, shell);
  pool.release(entry);
  assert.deepEqual(released, [near, shell]);
  pool.request('same', source, 60);
  assert.equal(pool.isLive(street), false);
});
