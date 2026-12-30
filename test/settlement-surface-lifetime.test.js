import assert from 'node:assert/strict';
import test from 'node:test';
import { Texture } from 'three/webgpu';
import { SettlementSurfaceLibrary } from '../src/editor/world/settlements/surfaces/SettlementSurfaceLibrary.js';
import { SETTLEMENT_ROLE_FALLBACK, SETTLEMENT_SURFACE_SETS } from '../src/editor/world/settlements/surfaces/SettlementDressing.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';

const dressing = { ...SETTLEMENT_ROLE_FALLBACK, cobble: 'cobble-cut' };

test('sites pool buildings only when their building surfaces and timber tone match', (t) => {
  const plan = {
    profile: { style: { key: 'test', topStyle: 'slate' } },
    buildings: [{ kind: 'house', variant: 0, x: 0, z: 0, yaw: 0, pad: 0, width: 8, depth: 6 }],
    props: [],
    streets: [],
  };
  const library = { acquire: () => ({ surfaces: Promise.resolve({}), release() {} }) };
  const site = (id) => {
    const result = new SettlementSite({ entry: { settlement: { id, cellX: 0, cellZ: 0 } }, plan,
      generator: { sampleHeight: () => 0 }, tileSize: 2, library });
    t.after(() => result.dispose());
    result.job.next();
    return result;
  };
  const first = site(2), differentPlaster = site(4), sameDressing = site(3);
  assert.equal(first.dressing.timberTone, differentPlaster.dressing.timberTone);
  assert.notEqual(first.dressing.plaster, differentPlaster.dressing.plaster);
  assert.notEqual(first.placements[0].key, differentPlaster.placements[0].key);
  assert.equal(first.placements[0].key, sameDressing.placements[0].key);
  for (const town of [first, differentPlaster, sameDressing]) {
    assert.ok(town.placements[0].key.startsWith(town.poolPrefix));
  }
});

function fixture() {
  const library = new SettlementSurfaceLibrary({ bakedSurfaces: 'runtime' });
  let fail, disposed = 0, photographed = 0;
  library.bakeSurface = () => new Promise((_, reject) => { fail = reject; });
  library.loadFiles = async name => { photographed++; return { name, dispose() { disposed++; } }; };
  return { library, fail: () => fail(new Error('injected load failure')),
    counts: () => ({ disposed, photographed }) };
}

test('release before a failed recipe cannot acquire an orphaned fallback', async () => {
  const f = fixture(), lease = f.library.acquire(dressing);
  const rejected = assert.rejects(lease.surfaces, /injected/);
  lease.release(); lease.release(); f.fail(); await rejected;
  assert.equal(f.library.sets.size, 0);
  assert.deepEqual(f.counts(), { disposed: 7, photographed: 7 });
});

test('one released owner cannot cancel a live owner or its fallback', async t => {
  const f = fixture(), first = f.library.acquire(dressing), second = f.library.acquire(dressing);
  const rejected = assert.rejects(first.surfaces, /injected/);
  first.release(); f.fail(); await rejected;
  const surfaces = await second.surfaces;
  assert.equal(surfaces.cobble.name, 'cobble-grey');
  assert.equal(f.library.sets.get('cobble-grey').uses, 1);
  second.release(); second.release(); await Promise.resolve();
  assert.equal(f.library.sets.size, 0);
  assert.equal(f.counts().disposed, 8);
  t.after(() => f.library.dispose());
});

test('disposing a library prevents late fallbacks and further acquisition', async () => {
  const f = fixture(), lease = f.library.acquire(dressing);
  const rejected = assert.rejects(lease.surfaces, /injected/);
  f.library.dispose(); f.fail(); await rejected; lease.release();
  assert.equal(f.library.sets.size, 0);
  assert.throws(() => f.library.acquireSet('cobble-grey'), /disposed/);
});

test('partially loaded photographed sets release every successful texture on failure', async () => {
  let disposed = 0;
  const library = new SettlementSurfaceLibrary({ loader: { loadAsync: async file => {
    if (file.includes('-normal')) throw new Error('missing normal');
    const texture = new Texture(); texture.addEventListener('dispose', () => disposed++); return texture;
  } } });
  await assert.rejects(library.loadFiles('cobble-grey', {}), /missing normal/);
  assert.equal(disposed, 2);
  library.dispose();
});

test('successful completion after release disposes its set without reviving the lease', async () => {
  const library = new SettlementSurfaceLibrary({ bakedSurfaces: 'runtime' });
  let finish, disposed = 0;
  library.bakeSurface = () => new Promise(resolve => { finish = resolve; });
  library.loadFiles = async name => ({ name, dispose() { disposed++; } });
  const lease = library.acquire(dressing);
  lease.release();
  finish({ name: 'cobble-cut', dispose() { disposed++; } });
  await lease.surfaces; await Promise.resolve();
  assert.equal(library.sets.size, 0); assert.equal(disposed, 8);
  library.dispose();
});

test('a failed fallback releases the other roles and both failed references', async t => {
  const f = fixture(), load = f.library.loadFiles;
  f.library.loadFiles = name => name === 'cobble-grey' ? Promise.reject(new Error('fallback failed')) : load(name);
  const warn = console.warn; console.warn = () => {};
  t.after(() => { console.warn = warn; f.library.dispose(); });
  const lease = f.library.acquire(dressing);
  const rejected = assert.rejects(lease.surfaces, /fallback failed/);
  f.fail(); await rejected; await Promise.resolve();
  lease.release(); assert.equal(f.library.sets.size, 0);
  assert.deepEqual(f.counts(), { disposed: 7, photographed: 7 });
});

test('disposal during a recipe fetch cannot start another bake', async t => {
  const originalFetch = globalThis.fetch;
  let deliver, bakes = 0, disposed = 0;
  globalThis.fetch = () => new Promise(resolve => { deliver = resolve; });
  t.after(() => { globalThis.fetch = originalFetch; });
  const library = new SettlementSurfaceLibrary();
  library.baker = { bake() { bakes++; assert.fail('bake after disposal'); }, dispose() { disposed++; } };
  const loading = library.generateProcedural('cobble-cut', {});
  library.dispose(); deliver({ ok: true, json: async () => ({}) });
  await assert.rejects(loading, /disposed/);
  assert.equal(bakes, 0); assert.equal(disposed, 1);
  assert.equal(library.baker, null); assert.equal(library.sets.size, 0);
});

test('a stale caller cannot revive a disposed surface library', async () => {
  const library = new SettlementSurfaceLibrary();
  library.dispose();
  await assert.rejects(library.generateProcedural('cobble-cut', {}, () => true),
    { cancelled: true, message: /disposed/ });
  assert.equal(library.baker, null);
});

test('bakes are counted apart from photographs, and waiting for another bake is not counted twice', async () => {
  const library = new SettlementSurfaceLibrary();
  let turn = Promise.resolve();
  library.surfaceBaker = { bake: () => (turn = turn.then(() => new Promise((resolve) => { setTimeout(resolve, 40, { dispose() {} }); }))), dispose() {} };
  const before = ['settlementSurfaceBakes', 'settlementSurfaceBakeMs'].map((name) => PerfCounters.get(name) ?? 0), started = performance.now();
  await Promise.all([library.bakeSurface('one', {}), library.bakeSurface('two', {})]);
  const [bakes, ms] = ['settlementSurfaceBakes', 'settlementSurfaceBakeMs'].map((name, index) => PerfCounters.get(name) - before[index]);
  assert.equal(bakes, 2);
  assert.ok(ms > 70 && ms <= performance.now() - started, `${ms} ms`);
  library.dispose();
});

/** A library whose loader answers as `answer` does, and which counts its bakes and freed maps. */
function filesFixture(answer) {
  const counts = { bakes: 0, disposed: 0, files: [] };
  const library = new SettlementSurfaceLibrary({ loader: { loadAsync: async (file) => {
    counts.files.push(file);
    await answer(file);
    const texture = new Texture();
    texture.addEventListener('dispose', () => { counts.disposed += 1; });
    return texture;
  } } });
  library.bakeSurface = async (name) => { counts.bakes += 1; return { name, dispose() {} }; };
  return { library, counts };
}

test('a preset surface comes from its files, and the baker is left alone', async () => {
  const { library, counts } = filesFixture(async () => {});
  const set = await library.acquireSet('brick-english');
  assert.equal(counts.bakes, 0);
  assert.deepEqual(counts.files.map((file) => file.split('/').at(-1)).sort(),
    ['brick-english-arm.webp', 'brick-english-color.webp', 'brick-english-normal.webp']);
  assert.equal(set.color.repeat.x, SETTLEMENT_SURFACE_SETS['brick-english'].repeat);
  assert.equal(set.tileMetres, SETTLEMENT_SURFACE_SETS['brick-english'].tileMetres);
  library.releaseSet('brick-english'); await Promise.resolve();
  assert.equal(counts.disposed, 3);
});

test('a missing file is baked instead, and what did load is freed', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { library, counts } = filesFixture(async (file) => { if (file.includes('-arm')) throw new Error('404'); });
  assert.equal((await library.acquireSet('cobble-cut')).name, 'cobble-cut');
  assert.deepEqual([counts.bakes, counts.disposed], [1, 2]);
});

test('a town left while its files load frees them, and starts no bake when they fail', async () => {
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const slow = filesFixture(() => gate), broken = filesFixture(async () => { await gate; throw new Error('404'); });
  const loading = [slow, broken].map(({ library }) => library.acquireSet('cobble-cut'));
  for (const { library } of [slow, broken]) library.releaseSet('cobble-cut');
  open();
  await loading[0];
  await assert.rejects(loading[1], /404/);
  assert.deepEqual([slow.counts.bakes, slow.counts.disposed, broken.counts.bakes], [0, 3, 0]);
});
