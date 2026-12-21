// P11 lifecycle tests (docs/plans/visual-realism/10-performance-2026-12-20.md and the
// P8–P12 vectors of 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { RealismTicketStore, TICKET_STATES } from '../../src/render/realism/runtime/realismTickets.js';
import { readVerified, realismStorageKey } from '../../src/render/realism/runtime/realismStorage.js';
import { admitWork, compareUtf8, paddedStride, predictedFrames, uploadChunks } from '../../src/render/realism/runtime/visualWorkQueue.js';
import { sha256Hex } from '../../src/cache/DerivedCacheKey.js';

const owned = () => {
  const resource = { disposed: 0, dispose() { this.disposed += 1; } };
  return resource;
};

test('an abort at every state releases owned resources exactly once and stops all work', () => {
  for (const stop of TICKET_STATES.slice(1, -2)) {
    const store = new RealismTicketStore();
    const ticket = store.request('surface/limestone', 'd1');
    const gpu = owned();
    for (const state of TICKET_STATES.slice(2)) {
      if (TICKET_STATES.indexOf(state) > TICKET_STATES.indexOf(stop)) break;
      store.advance(ticket, state, state === 'gpuPreparing' ? { gpu } : {});
    }
    store.cancel(ticket);
    store.cancel(ticket);
    assert.equal(store.isCurrent(ticket), false);
    assert.equal(store.advance(ticket, 'published'), false, 'zero work after release');
    assert.ok(gpu.disposed <= 1);
    assert.equal(store.released, 1);
    assert.equal(ticket.cpu, null);
  }
});

test('duplicate tickets coalesce; a newer request supersedes; late completions are refused', () => {
  const store = new RealismTicketStore();
  const a = store.request('slot', 'd1');
  assert.equal(store.request('slot', 'd1'), a);
  const b = store.request('slot', 'd2');
  assert.notEqual(a, b);
  assert.equal(a.signal.aborted, true);
  assert.equal(store.advance(a, 'building'), false, 'late completion of the superseded ticket');
  assert.equal(store.advance(b, 'building'), true);
  assert.equal(store.advance(b, 'requested'), false, 'never backwards');
});

test('A → B → A teleports never publish two epochs as one set', () => {
  const store = new RealismTicketStore();
  const first = store.request('room/a', 'x');
  store.advance(first, 'published');
  const sibling = store.request('room/b', 'y');
  store.newEpoch();
  assert.equal(store.advance(sibling, 'published'), false, 'the old epoch cannot publish');
  const fresh = store.request('room/b', 'y');
  store.advance(fresh, 'published');
  assert.equal(store.publishedSet(['room/a', 'room/b']), null, 'mixed epochs are not a set');
  const again = store.request('room/a', 'x');
  store.advance(again, 'published');
  assert.ok(store.publishedSet(['room/a', 'room/b']));
  assert.equal(first.state, 'retired');
});

test('device loss keeps validated CPU products and bumps the generation', () => {
  const store = new RealismTicketStore();
  const t = store.request('lut/temperate', 'k');
  const gpu = owned();
  store.advance(t, 'cpuReady', { cpu: { bytes: 1 } });
  store.advance(t, 'gpuPreparing', { gpu });
  const kept = store.deviceLost();
  assert.equal(gpu.disposed, 1);
  assert.deepEqual(kept, [{ slotKey: 'lut/temperate', contentDigest: 'k', cpu: { bytes: 1 } }]);
  assert.equal(store.isCurrent(t), false);
  const retry = store.request('lut/temperate', 'k');
  assert.equal(retry.deviceGeneration, 1);
});

test('ten unload cycles leave nothing retained', () => {
  const store = new RealismTicketStore();
  const resources = [];
  for (let i = 0; i < 10; i += 1) {
    const t = store.request('cube/live', `rev${i}`);
    const r = owned();
    resources.push(r);
    store.advance(t, 'gpuPreparing', { gpu: r });
    store.advance(t, 'published');
  }
  store.retire(store.published.get('cube/live'));
  assert.ok(resources.every(r => r.disposed === 1));
});

test('storage keys: canonical, NaN rejected, transient inputs refused; corruption evicts and rebuilds once', async () => {
  const a = await realismStorageKey({ schema: 1, algorithmRevision: 2, seedDomain: 'world', product: 'transfer', config: { b: 1, a: 2 } });
  const b = await realismStorageKey({ product: 'transfer', seedDomain: 'world', algorithmRevision: 2, schema: 1, config: { a: 2, b: 1 } });
  assert.equal(a.id, b.id);
  await assert.rejects(realismStorageKey({ schema: 1, product: 'x', config: { v: NaN } }));
  await assert.rejects(realismStorageKey({ schema: 1, product: 'x', camera: [0, 0, 0] }), /transient/);
  const good = new Uint8Array([1, 2, 3]);
  const entries = new Map([[a.id, { schema: 1, digest: 'bad', bytes: good }]]);
  let rebuilds = 0;
  const store = {
    read: async id => entries.get(id) ?? null,
    evict: async id => entries.delete(id),
    rebuild: async () => { rebuilds += 1; return good; },
    write: async (id, entry) => entries.set(id, entry),
  };
  const first = await readVerified(a, 1, store);
  assert.deepEqual([first.source, first.cause], ['rebuilt', 'bad digest']);
  assert.equal(entries.get(a.id).digest, await sha256Hex(good));
  assert.equal((await readVerified(a, 1, store)).source, 'cache');
  const failing = { ...store, read: async () => ({ schema: 9, digest: '', bytes: good }), rebuild: async () => { throw new Error('offline'); } };
  const logs = [];
  const fallback = await readVerified(a, 1, { ...failing, log: m => logs.push(m) });
  assert.equal(fallback.source, 'fallback');
  assert.match(logs[0], /unknown schema/);
  assert.equal(rebuilds, 1);
});

test('queue: order, predicted frames, admission, byte reservations and row chunks', () => {
  assert.equal(predictedFrames(50, 20, 5), 360);
  assert.equal(predictedFrames(5, 20, 5), 0);
  assert.equal(predictedFrames(1e6, 0, 0), 3600);
  assert.ok(compareUtf8('a', 'é') < 0);
  const base = { generation: 1, framesToVisible: 0, uploadBytes: 10, reserveBytes: 10, needsGpu: false };
  const pending = [
    { ...base, slotKey: 'far', visible: false, framesToVisible: 600 },
    { ...base, slotKey: 'giant', visible: true, reserveBytes: 1e9 },
    { ...base, slotKey: 'room', occupiedRoom: true, needsGpu: true },
    { ...base, slotKey: 'room2', occupiedRoom: true, needsGpu: true },
    { ...base, slotKey: 'seen', visible: true },
    { ...base, slotKey: 'seen', visible: true },
  ];
  const { started, rejected } = admitWork(pending, {
    workerSlots: 2, gpuPreparing: false, hostUploadBytes: 1e6, profileUploadBytes: 512 * 1024, totalBudgetBytes: 1e6, reservedBytes: 0,
  });
  assert.deepEqual(started.map(r => r.slotKey), ['room', 'seen', 'far'], 'one GPU preparation, two workers, coalesced');
  assert.equal(rejected[0].reason, 'larger than total budget');
  assert.equal(paddedStride(2048), 2048);
  assert.equal(paddedStride(300), 512);
  assert.equal(uploadChunks(512, 2048, 512 * 1024).length, 2);
  assert.equal(uploadChunks(512, 2048, 512 * 1024)[0].count, 256);
  assert.equal(uploadChunks(1, 4096, 1024), null, 'unsupported: no partial row upload');
});
