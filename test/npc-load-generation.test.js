import assert from 'node:assert/strict';
import test from 'node:test';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';

test('a retired resident load cannot spawn a new world resident or delete its pending task', async () => {
  const loads = [], spawned = [];
  const npcs = Object.assign(Object.create(NpcSystem.prototype), {
    disposed: false, entries: new Map(), pending: new Map(), desired: new Map(), failed: new Set(),
    made: { retain() {}, load: ({ kind }) => new Promise(resolve => loads.push({ kind, resolve })) },
    spawn: (record, template) => spawned.push([record.kind, template]),
  });
  npcs.setManifest([{ id: 'shared', kind: 'old' }]);
  const previous = npcs.pending.get('shared');
  npcs.clear();
  npcs.setManifest([{ id: 'shared', kind: 'new' }]);
  const active = npcs.pending.get('shared');
  loads[0].resolve('old model');
  await previous;
  assert.deepEqual(spawned, []);
  assert.equal(npcs.pending.get('shared'), active);
  loads[1].resolve('new model');
  await active;
  assert.deepEqual(spawned, [['new', 'new model']]);
  assert.equal(npcs.pending.size, 0);
});

test('a failed resident template does not block a replacement kind', async () => {
  const loads = [], spawned = [];
  const npcs = Object.assign(Object.create(NpcSystem.prototype), {
    disposed: false, entries: new Map(), pending: new Map(), desired: new Map(), failed: new Set(),
    made: { retain() {}, load: ({ kind }) => new Promise(resolve => loads.push({ kind, resolve })) },
    spawn: record => spawned.push(record.kind),
  });
  npcs.desired.set('shared', { id: 'shared', kind: 'old' });
  npcs.failed.add('shared');
  npcs.setManifest([{ id: 'shared', kind: 'new' }]);
  const pending = npcs.pending.get('shared');
  assert.equal(loads[0].kind, 'new');
  loads[0].resolve({});
  await pending;
  assert.deepEqual(spawned, ['new']);
});
