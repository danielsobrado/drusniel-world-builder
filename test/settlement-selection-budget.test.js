import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Matrix4, MeshBasicNodeMaterial } from 'three/webgpu';
import { settlementCoverageDraws } from '../src/world-partition/providers/SettlementDrawEvidence.js';
import { settlementSelectionJob, placeSettlementRows, settlementSiteDrawn, settlementCoverageStale } from '../src/editor/world/settlements/view/SettlementSelection.js';
import { SETTLEMENT_VIEW, SettlementView } from '../src/editor/world/settlements/view/SettlementView.js';
import { publishSettlementRows } from '../src/editor/world/settlements/view/SettlementRowPublication.js';
import { ITERATOR_PENDING } from '../src/editor/stylized/ResumableIterator.js';
import { createInstancedRenderers, disposeInstancedRenderers } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

function fixture(t) {
  const root = new Group(), geometry = new BoxGeometry(), material = new MeshBasicNodeMaterial();
  const entries = new Map(Array.from({ length: 3 }, (_, i) => {
    const tier = band => ({ meshes: createInstancedRenderers({ root,
      partsByPrototype: [[{ geometry, material }]], capacity: 1024, name: `${i}-${band}` })[0] });
    return [`house-${i}`, { state: 'ready', near: tier('near'), far: tier('far') }];
  }));
  const placements = Array.from({ length: 1000 }, (_, i) => ({ key: `house-${i % 3}`, kind: 'house', variant: 0,
    x: i / 100, z: 0, y: 0, small: false, blend: 0, shown: 0,
    near: { matrix: new Matrix4().makeTranslation(i / 100, 0, 0), seed: i / 1000 },
    far: { matrix: new Matrix4().makeTranslation(i / 100, 0, 0), seed: i / 1000 } }));
  const view = { root, origin: { x: 0, z: 0 }, rows: new Map(), culls: false,
    sites: new Map([[1, { id: 1, surfaces: {}, plan: { profile: { style: {} }, buildings: placements }, placements }]]),
    pool: { request: key => entries.get(key), get: key => entries.get(key), tier: (entry, band) => entry[band] } };
  t.after(() => { for (const entry of entries.values()) for (const band of ['near', 'far']) disposeInstancedRenderers(root, [entry[band].meshes]); geometry.dispose(); material.dispose(); });
  return { view, entries, placements };
}
function run(view, timestamp, focus = { x: 0, z: 0 }) {
  const job = settlementSelectionJob(view, focus, timestamp, SETTLEMENT_VIEW);
  let steps = 0;
  for (;;) {
    const before = PerfCounters.get('settlementPlacementsEvaluated') + PerfCounters.get('settlementRetirementRowsChecked');
    const step = job.next(); steps++;
    assert.ok(PerfCounters.get('settlementPlacementsEvaluated') + PerfCounters.get('settlementRetirementRowsChecked') - before <= 32,
      'one scheduler unit never traverses the complete town');
    if (step.done) return { fading: step.value, steps };
    assert.ok(steps < 1000);
  }
}

test('dense-town selection yields, retains rows during suspension and stops rewriting settled tiers', t => {
  const f = fixture(t);
  for (const time of [0, 100, 200, 400]) assert.ok(run(f.view, time).steps > 1);
  assert.equal(f.view.visibleBuildings, 1000);
  assert.equal([...f.entries.values()].reduce((sum, e) => sum + e.near.meshes[0].count, 0), 1000);
  PerfCounters.reset(); run(f.view, 500);
  assert.equal(PerfCounters.get('stylizedInstanceRowsCompared'), 0, 'unchanged membership/fades cause no matrix traversal');
  const before = [...f.entries.values()].map(e => e.near.meshes[0].instanceMatrix.array.slice());
  const job = settlementSelectionJob(f.view, { x: 200, z: 0 }, 600, SETTLEMENT_VIEW);
  job.next();
  const suspended = [...f.entries.values()].map(e => e.near.meshes[0].count);
  placeSettlementRows(f.view);
  assert.deepEqual([...f.entries.values()].map(e => e.near.meshes[0].count), suspended,
    'placing retained tiers does not advance an exhausted selection budget');
  assert.ok(before.every((array, i) => array.length === [...f.entries.values()][i].near.meshes[0].instanceMatrix.array.length));
  // A new current-world cycle also retires publications from an evicted site.
  f.view.sites.clear(); run(f.view, 700);
  assert.ok([...f.entries.values()].every(e => e.near.meshes[0].count === 0 && e.far.meshes[0].count === 0));
});

test('origin movement preserves complete old tiers until their own rows are rewritten', t => {
  const f = fixture(t); run(f.view, 0); run(f.view, 400);
  const mesh = f.entries.get('house-0').near.meshes[0];
  const x = mesh.instanceMatrix.array[12] + mesh.position.x;
  f.view.origin.x = 4096; placeSettlementRows(f.view);
  assert.equal(mesh.instanceMatrix.array[12] + mesh.position.x + 4096, x);
  run(f.view, 800);
  assert.equal(mesh.instanceMatrix.array[12] + mesh.position.x + 4096, x);
});

test('settled row placement skips unchanged tiers and cleans up only after retirement', t => {
  const f = fixture(t); run(f.view, 0); run(f.view, 400); placeSettlementRows(f.view);
  PerfCounters.reset();
  for (let frame = 0; frame < 100; frame++) placeSettlementRows(f.view);
  assert.equal(PerfCounters.get('settlementPlacementTiersVisited'), 0);
  const rows = f.view.rows.get('house-0');
  const tier = { meshes: [new Group()] };
  f.view.root.add(...tier.meshes);
  rows.tiers.set(tier, rows.tiers.values().next().value);
  for (const mesh of tier.meshes) mesh.removeFromParent();
  f.view.pool.retirementVersion = 1; placeSettlementRows(f.view);
  assert.ok(!rows.tiers.has(tier));
  assert.ok(PerfCounters.get('settlementPlacementTiersVisited') > 0);
  PerfCounters.reset(); placeSettlementRows(f.view);
  assert.equal(PerfCounters.get('settlementPlacementTiersVisited'), 0);
  const live = f.entries.get('house-1').near.meshes[0], x = live.instanceMatrix.array[12];
  f.view.origin.x = 128; placeSettlementRows(f.view);
  assert.equal(live.instanceMatrix.array[12] + live.position.x + 128, x);
  PerfCounters.reset(); run(f.view, 800); placeSettlementRows(f.view);
  assert.equal(PerfCounters.get('settlementPlacementTiersVisited'), 0, 'publication positions tiers without another complete pass');
});

test('skyline handover waits for this site buildings, fades and published tiers', t => {
  const f = fixture(t), site = f.view.sites.get(1);
  site.pavingReady = true;
  assert.equal(settlementSiteDrawn(f.view, site), false);
  run(f.view, 0);
  assert.equal(settlementSiteDrawn(f.view, site), false, 'zero-opacity buildings do not replace massing');
  run(f.view, 400);
  for (const entry of f.entries.values()) for (const band of ['near', 'far']) {
    for (const mesh of entry[band].meshes) mesh.visible = mesh.count > 0;
  }
  assert.equal(settlementSiteDrawn(f.view, site), true);
  const tier = f.entries.get('house-0').near;
  tier.publication = {};
  assert.equal(settlementSiteDrawn(f.view, site), false, 'a replacement tier is still staged');
  delete tier.publication;
  f.entries.set('unrelated-town', { state: 'queued' });
  assert.equal(settlementSiteDrawn(f.view, site), true, 'unrelated content does not hold the skyline');
  site.buildingCoverage.camera = new Matrix4();
  f.view.cameraMatrix = new Matrix4().makeTranslation(0, 0, 120);
  f.view.selectionJob = {};
  assert.equal(settlementSiteDrawn(f.view, site), true, 'a move keeps the handover while a pass re-checks it');
  f.view.selectionJob = null;
  assert.equal(settlementSiteDrawn(f.view, site), false, 'a move past the limit with no pass running is stale');
  assert.equal(settlementCoverageStale(f.view, site), true, 'the view then schedules a full pass');
  f.view.cameraMatrix = new Matrix4().makeRotationY(Math.PI / 2);
  assert.equal(settlementSiteDrawn(f.view, site), false, 'a camera turn invalidates old coverage');
  f.entries.get('house-0').state = 'failed';
  run(f.view, 800);
  assert.equal(settlementSiteDrawn(f.view, site), false, 'failed required buildings retain massing');
  f.entries.delete('unrelated-town');
});

test('a house that left the view since the last full pass does not bring the stand-in boxes back', t => {
  const f = fixture(t), site = f.view.sites.get(1);
  run(f.view, 0); run(f.view, 400);
  const show = () => { for (const entry of f.entries.values()) for (const band of ['near', 'far']) {
    for (const mesh of entry[band].meshes) mesh.visible = mesh.count > 0;
  } };
  show();
  const coverage = site.buildingCoverage, gone = [...coverage.required.keys()][0];
  f.view.culls = true;
  f.view.inView = placement => placement.key !== gone;
  run(f.view, 500); show();
  // As while that pass was still under way: its rows are out, its coverage is not.
  site.buildingCoverage = coverage;
  assert.ok(f.entries.get(gone).near.meshes.every(mesh => mesh.count === 0));
  assert.equal(settlementSiteDrawn(f.view, site), true);
  assert.equal(settlementCoverageDraws(f.view, coverage).missing, 0);
  const kept = [...coverage.required.keys()][1];
  for (const band of ['near', 'far']) for (const mesh of f.entries.get(kept)[band].meshes) mesh.visible = false;
  assert.equal(settlementSiteDrawn(f.view, site), false, 'a house still wanted and not shown is missing');
});

test('a settled pass sends no row changes, and a tier that left and returned is published again', t => {
  const f = fixture(t); for (const time of [0, 400, 800]) run(f.view, time);
  const count = key => f.view.rows.get(key).storage.buckets.near.length;
  const rows = f.view.rows.get('house-0'), row = rows.storage.buckets.near[0], total = count('house-0');
  run(f.view, 1200);
  assert.equal(rows.storage.buckets.near[0], row, 'unchanged placements keep their published row object');
  assert.equal(count('house-0'), total);
  const entry = f.entries.get('house-0');
  entry.state = 'loading'; run(f.view, 1600);
  assert.equal(f.view.rows.has('house-0'), false);
  entry.state = 'ready'; for (const time of [2000, 2400, 2800]) run(f.view, time);
  assert.notEqual(f.view.rows.get('house-0'), rows);
  assert.equal(count('house-0'), total, 'every placement is sent to the new rows');
});

test('cancelled settlement pass resends uncommitted classifications', t => {
  const f = fixture(t);
  run(f.view, 0);
  const budget = { settings: { enabled: true }, canPublish: () => false,
    slicedInstanceUploads: { *stage() { yield ITERATOR_PENDING; return false; } } };
  const job = settlementSelectionJob(f.view, { x: 0, z: 0 }, 400, SETTLEMENT_VIEW, budget);
  for (let i = 0; i < 100; i++) {
    const step = job.next();
    assert.equal(step.done, false);
    if (step.value === ITERATOR_PENDING) break;
  }
  assert.ok(f.placements.some(p => p.sent?.near > 0));
  f.view.selectionJob = job;
  SettlementView.prototype.cancelSelection.call(f.view);
  assert.equal(f.view.selectionJob, null);
  run(f.view, 800);
  assert.equal([...f.entries.values()].reduce((sum, e) => sum + e.near.meshes[0].count, 0), 1000);
});

test('staged rebase keeps old anchor and rows until atomic publication', t => {
  const f = fixture(t); run(f.view, 0); run(f.view, 400);
  const rows = f.view.rows.get('house-0'), mesh = f.entries.get('house-0').near.meshes[0];
  const initial = mesh.instanceMatrix.array[12] + mesh.position.x;
  const old = mesh.instanceMatrix.array.slice();
  f.view.origin.x = 4096; placeSettlementRows(f.view);
  const budget = { settings: { enabled: true }, canPublish: () => true,
    slicedInstanceUploads: { *stage() { yield ITERATOR_PENDING; return false; } } };
  const job = publishSettlementRows(f.view, 'house-0', new Map(), budget);
  let paused = false;
  for (let i = 0; i < 1000; i++) {
    const step = job.next();
    if (step.value === ITERATOR_PENDING) { paused = true; break; }
    assert.equal(step.done, false);
  }
  assert.ok(paused);
  assert.equal(rows.anchor.x, 0);
  assert.deepEqual(mesh.instanceMatrix.array, old);
  f.view.origin.x = 5000; placeSettlementRows(f.view);
  assert.equal(mesh.instanceMatrix.array[12] + mesh.position.x + 5000, initial);
  while (!job.next().done) {}
  assert.equal(rows.anchor.x, 4096);
  assert.equal(mesh.instanceMatrix.array[12] + mesh.position.x + 5000, initial);
});

test('a cancelled rebase never publishes its proposed anchor or version', t => {
  const f = fixture(t); run(f.view, 0); run(f.view, 400);
  const rows = f.view.rows.get('house-0'), mesh = f.entries.get('house-0').near.meshes[0];
  const before = mesh.instanceMatrix.array.slice(), published = rows.published.near;
  f.view.origin.x = 4096;
  let cleaned = false;
  const budget = { settings: { enabled: true }, canPublish: () => true,
    slicedInstanceUploads: { *stage() { try { yield ITERATOR_PENDING; return false; } finally { cleaned = true; } } } };
  const job = publishSettlementRows(f.view, 'house-0', new Map(), budget);
  for (let i = 0; i < 1000; i++) {
    const step = job.next();
    if (step.value === ITERATOR_PENDING) break;
    assert.equal(step.done, false);
  }
  job.return();
  assert.equal(cleaned, true);
  assert.equal(rows.anchor.x, 0);
  assert.equal(rows.published.near, published);
  assert.deepEqual(mesh.instanceMatrix.array, before);
  run(f.view, 800);
  assert.equal(rows.anchor.x, 4096);
});

test('a pass publishes fade clocks the GPU runs, then static values once they settle', t => {
  const f = fixture(t); run(f.view, 0);
  const dither = f.entries.get('house-0').near.meshes[0].geometry.getAttribute('instanceDither').array;
  assert.ok(dither[0] >= 2, 'a starting fade is published as a GPU clock, not a stepped value');
  assert.equal(f.view.fadeSettlesAt, SETTLEMENT_VIEW.fadeSeconds * 1000);
  assert.equal(run(f.view, 5000).fading, false);
  assert.equal(dither[0], 1, 'a settled fade is static');
});
