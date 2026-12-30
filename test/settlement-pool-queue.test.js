import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, InstancedMesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { packedMeshBytes, settlementResidencyFilter } from '../src/editor/world/settlements/view/SettlementPrototypeBudget.js';
import { advanceSettlementPrewarm } from '../src/editor/world/settlements/view/SettlementPrewarm.js';
import { SettlementPrototypePool } from '../src/editor/world/settlements/view/SettlementPrototypePool.js';
import { buildStoneMeshData } from '../src/editor/world/settlements/view/SettlementStoneMesh.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

const source = { style: 'test', kind: 'house', variant: 0, surfaces: null };

test('settlement tier release and pruning advance the retirement clock', () => {
  const root = new Group(), pool = new SettlementPrototypePool({ root, worker: { available: false, inFlight: 0, dispose() {} } });
  const tier = () => {
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicNodeMaterial(), 1);
    root.add(mesh); return { meshes: [mesh] };
  };
  try {
    const first = pool.request('first', source, 1), second = pool.request('second', source, 2);
    first.near = tier(); first.far = tier(); second.near = tier();
    assert.equal(pool.retirementVersion, 0);
    pool.release(first); assert.equal(pool.retirementVersion, 2);
    pool.clear(); assert.equal(pool.retirementVersion, 3);
    assert.equal(root.children.length, 0);
  } finally { pool.dispose(); }
});

test('settlement queue keeps nearest and equal-priority order without repeated sorts', () => {
  const worker = { available: false, inFlight: 0, dispose() {} };
  const pool = new SettlementPrototypePool({ root: new Group(), worker });
  let sorts = 0;
  pool.queue.sort = function (compare) { sorts++; return Array.prototype.sort.call(this, compare); };
  try {
    pool.request('far', source, 10);
    pool.request('equal-first', source, 2);
    pool.request('equal-last', source, 2);
    pool.request('middle', source, 5);
    assert.equal(pool.take(() => false), null);
    assert.equal(pool.take(() => false), null);
    assert.equal(sorts, 1, 'worker-only queues stay sorted while no work is eligible');
    assert.equal(pool.take(() => true).key, 'equal-last');
    assert.equal(pool.take(() => true).key, 'equal-first');
    assert.equal(sorts, 1);
    pool.request('far', source, 1);
    assert.equal(pool.take(() => true).key, 'far', 'a nearer request invalidates sorting');
    assert.equal(sorts, 2);
    pool.prune(key => key !== 'middle');
    assert.equal(pool.take(() => true), null, 'pruning cannot dispatch released work');
  } finally {
    pool.dispose();
  }
});

test('worker failure requeues variants in nearest order after the previous queue was sorted', async () => {
  const failures = [];
  const worker = {
    available: true, inFlight: 0, dispose() {},
    build() {
      this.inFlight++;
      return new Promise((_resolve, reject) => failures.push(reject));
    },
  };
  const pool = new SettlementPrototypePool({ root: new Group(), worker });
  try {
    pool.request('near', source, 1);
    pool.request('far', source, 10);
    pool.dispatch();
    assert.equal(failures.length, 2);
    assert.equal(pool.queue.length, 0);
    worker.available = false;
    // Return the jobs in their dispatch order, so appending alone is unsorted.
    for (const reject of failures) reject(new Error('worker stopped'));
    await Promise.resolve();
    assert.equal(pool.take(() => true).key, 'near');
    assert.equal(pool.take(() => true).key, 'far');
  } finally {
    pool.dispose();
  }
});

test('a variant tier starts sized for every placement that draws it, so an approach never grows it', () => {
  const pool = new SettlementPrototypePool({ root: new Group(), worker: { available: false, inFlight: 0, dispose() {} } });
  try {
    const entry = pool.request('wall', source, 1, 37);
    pool.request('wall', source, 1, 5);
    assert.equal(entry.capacity, 37, 'a smaller count never shrinks the hint');
    const tier = pool.createTier(entry, 'near', [{ slot: 'stone', geometry: new BoxGeometry(), material: new MeshBasicNodeMaterial() }], true);
    assert.equal(tier.capacity, 64);
    entry.near = tier;
    assert.ok(pool.tier(entry, 'near', 37) === tier, 'no growth for the counted placements');
  } finally { pool.dispose(); }
});

test('completed worker meshes apply backpressure until installed and prefer nearest result', async () => {
  const completions = [];
  const worker = { available: true, inFlight: 0, dispose() {},
    build() {
      this.inFlight++;
      return new Promise(resolve => completions.push(data => { this.inFlight--; resolve(data); }));
    },
  };
  const pool = new SettlementPrototypePool({ root: new Group(), worker });
  try {
    for (let i = 0; i < 12; i++) pool.request('house-' + i, source, i);
    const data = { near: [{ attributes: { position: { array: new Float32Array(12) } } }], far: null };
    pool.dispatch();
    for (const done of completions.splice(0)) done(data);
    await Promise.resolve();
    pool.dispatch();
    for (const done of completions.splice(0)) done(data);
    await Promise.resolve();
    pool.dispatch();
    assert.equal(completions.length, 0);
    assert.equal(pool.getQueueStatus().built, 4);
    assert.equal(pool.getQueueStatus().pendingMeshBytes, 4 * 48);
    pool.built.reverse();
    let installed;
    pool.complete = entry => { installed = entry.key; return true; };
    assert.equal(pool.advance(), true);
    assert.equal(installed, 'house-0');
    pool.dispatch();
    assert.equal(completions.length, 1);
    pool.prune(() => false);
    completions.pop()(data);
    await Promise.resolve();
    assert.equal(pool.built.length, 0);
  } finally { pool.dispose(); }
});

test('packed prototype bytes count shared array backing stores only once', () => {
  const array = new Float32Array(12);
  const part = { attributes: { position: { array }, normal: { array: array.subarray(3) } } };
  assert.equal(packedMeshBytes({ near: [part], far: [part] }), array.byteLength);
});

test('prototype residency retains exact keys after same-dressing town eviction', () => {
  const keep = settlementResidencyFilter([
    { poolPrefix: 'stone|', placements: [], keyCounts: new Map([['stone|house-a', 2]]) },
    { poolPrefix: 'wood|' },
  ]);
  assert.equal(keep('stone|house-a'), true);
  assert.equal(keep('stone|house-b'), false);
  assert.equal(keep('wood|house-b'), true);
  assert.equal(keep('other|house-a'), false);
});

test('prewarm scans bounded slices and retains only nearby distinct variants', () => {
  const placements = [
    { key: 'a', x: 100, z: 0 }, { key: 'b', x: 50, z: 0 },
    { key: 'a', x: 5, z: 0 }, { key: 'c', x: 10, z: 0 },
    { key: 'd', x: 500, z: 0 }, { key: 'e', x: 1, z: 0, districtKey: 'proxy' },
  ];
  const site = { surfaces: {}, placements, districtTargets: new Set(['proxy']),
    centre: { x: 0, z: 0 } };
  const settings = { prewarmScanBatch: 2, prewarmRequests: 2, prewarmRadiusMetres: 240 };
  const requested = [];
  const advance = () => advanceSettlementPrewarm(site, { x: 0, z: 0 }, settings, (p, distance) => requested.push([p.key, distance]));
  assert.equal(advance(), false);
  assert.equal(site.prewarmState.cursor, 2);
  assert.equal(advance(), false);
  assert.ok(site.prewarmState.candidates.size <= 2);
  assert.equal(advance(), true);
  assert.deepEqual(requested, [['a', 5], ['c', 10]]);
  assert.equal(advance(), false);
});

const pebble = { style: { style: 'granite' }, kind: 'boulder', variant: 0, surfaces: null };

test('a worker makes the stones, and only trim is made on the main thread', async () => {
  const asked = [];
  const worker = { available: true, inFlight: 0, dispose() {}, build(style, kind, variant) { asked.push(kind); return Promise.resolve(buildStoneMeshData(style, kind, variant).data); } };
  const root = new Group(), pool = new SettlementPrototypePool({ root, worker });
  try {
    const entry = pool.request('stone', pebble, 1), before = PerfCounters.snapshot().settlementStonePrepMs ?? 0;
    assert.equal(pool.advance(), false, 'nothing blocks the frame');
    assert.deepEqual(asked, ['boulder']);
    await Promise.resolve();
    assert.equal(pool.advance(), true);
    assert.equal(entry.state, 'ready');
    assert.equal(entry.far, null);
    const [mesh] = entry.near.meshes;
    assert.equal(mesh.castShadow, true);
    assert.ok(mesh.geometry.index.array instanceof Uint16Array);
    assert.deepEqual(['position', 'normal', 'color', 'uv'].filter((name) => !mesh.geometry.getAttribute(name)), []);
    assert.equal(pool.stonesLoading, undefined, 'the library stays off the main thread');
    assert.ok(PerfCounters.snapshot().settlementStonePrepMs > before);
  } finally { pool.dispose(); }
});

test('without a worker stones wait for their library, which the first of them fetches', async () => {
  const pool = new SettlementPrototypePool({ root: new Group(), worker: { available: false, inFlight: 0, dispose() {} } });
  try {
    const entry = pool.request('stone', pebble, 1);
    assert.equal(pool.advance(), false, 'nothing blocks the frame');
    assert.equal(pool.pending, 1);
    await pool.stonesLoading;
    assert.equal(pool.advance(), true);
    assert.equal(entry.state, 'ready');
    assert.equal(pool.pending, 0);
  } finally { pool.dispose(); }
});
