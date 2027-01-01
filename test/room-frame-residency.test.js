import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Group, PerspectiveCamera } from 'three/webgpu';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';
import { settlementInteriorJob } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { bakeFrame } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { InteriorResidency } from '../src/editor/world/settlements/view/interior/InteriorResidency.js';
import { selectPortal } from '../src/editor/world/settlements/view/interior/InteriorPortal.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const settings = { ...load('interior-construction'), ...load('qa/interior-residency'), timber: load('qa/marlne-joinery').timber };
const door = buildingDoor('granite-slate', 'tavern', 0);
const first = { kind: 'tavern', door, x: 13, z: 12, pad: 40, yaw: 0, variant: 0 };
const second = { ...first, x: 33, yaw: Math.PI / 2 };
const centre = { x: 140200, z: -242320 };
const plan = { buildings: [first, second], profile: { rank: 2 } };
const focus = b => ({ x: centre.x + b.x, z: centre.z - b.z });
const far = { x: 0, z: 0 };

function setup(t) {
  const pending = new Set(), calls = [];
  const preparation = { settings: { enabled: true }, renderer: { backend: { device: {} } },
    requestMaterial(m) { pending.add(m); }, cancel(m) { pending.delete(m); },
    isMaterialReady() { return this.ready; }, isMaterialPrepared() { return this.ready && !this.bypassed; } };
  const residency = new InteriorResidency(settings, () => ({
    postMessage(data) { calls.push({ worker: this, data: structuredClone(data) }); },
    terminate() { this.stopped = true; },
  }));
  const site = Object.assign(Object.create(SettlementSite.prototype), {
    id: 8, centre, plan, settlement: { id: 8 }, residency, paving: new Group(), props: null,
    surfaces: {}, pavingArrays: [], getDrawPreparation: () => null, releaseSurfaces() {},
  });
  const index = site.roomIndex = residency.index(site, { seed: 56 }, 2);
  site.interiorArrays = drainJob(settlementInteriorJob(plan, null, null, index));
  site.installPaving();
  const view = { terrainView: { drawPreparation: preparation, worldPartition: {} },
    sites: new Set([site]), predictor: { vx: 0, vz: 0 } };
  function update(p = focus(first), now = 0, yieldNow = () => false) {
    residency.update(view, p, null, now, yieldNow);
  }
  function finish(call = calls.at(-1)) {
    const { worker, data } = call;
    worker.onmessage({ data: { token: data.token, groups: bakeFrame(data, null), ms: 1 } });
  }
  /** Frames at 50 Hz with no work budget, as the render loop calls it. */
  let clock = 0;
  function play(p, seconds = 1) {
    for (const end = clock + seconds * 1000; clock < end;) update(p, clock += 20, () => true);
  }
  t.after(() => { site.dispose(); residency.reset(); });
  return { site, view, residency, preparation, calls, pending, update, finish, play };
}

test('a facing or approaching portal wins from the street, occupancy and hysteresis survive turns and rebase', t => {
  const { site } = setup(t);
  const [a, b] = site.roomIndex.rooms;
  const camera = new PerspectiveCamera();
  const probe = (gap, current = null, vz = 0) => selectPortal([site], {
    x: focus(first).x + door.x, z: focus(first).z - a.shell.front - gap,
  }, camera, { vx: 0, vz }, current, settings.residency);
  assert.equal(probe(5), null);
  assert.equal(probe(5, null, 3), a);
  camera.rotation.y = Math.PI;
  camera.position.set(12345, 99, -999);
  camera.updateMatrixWorld();
  assert.equal(probe(5), a);
  assert.equal(probe(8), null);
  assert.equal(probe(8, a), a);
  assert.equal(probe(11, a), null);
  assert.equal(probe(0), a);
  assert.equal(selectPortal([site], focus(second), null, { vx: 0, vz: 0 }, a, settings.residency), b);
});

test('staging shares materials, obeys budget and publishes only after preparation, eviction is exact', t => {
  const { site, residency, preparation, calls, pending, update, finish, play } = setup(t);
  const baseline = site.roomMeshes.map(m => m.geometry.index.array.slice());
  update(focus(first), 0, () => true);
  assert.equal(calls.length, 0);
  update();
  finish();
  update();
  const { ranges } = residency.state.room;
  assert.equal(pending.size, 6 + ranges.length);
  assert.ok(site.roomMeshes.every(m => m.geometry.drawRange.count === Infinity));
  const { meshes } = residency.state;
  let geometry = 0, materials = 0;
  for (const m of meshes) {
    assert.equal(m.parent.visible, false);
    assert.ok(site.roomMeshes.some(base => base.material === m.material));
    m.geometry.addEventListener('dispose', () => geometry++);
    m.material.addEventListener('dispose', () => materials++);
  }
  preparation.ready = true;
  update();
  assert.equal(pending.size, 0);
  assert.ok(meshes.every(m => m.parent === site.paving));
  assert.equal(site.roomMeshes.filter(m => Number.isFinite(m.geometry.drawRange.count)).length, 3);
  update();
  assert.equal(calls.length, 1);
  play(far);
  assert.equal(residency.state, null);
  assert.equal(geometry, 3);
  assert.equal(materials, 0);
  assert.ok(site.roomMeshes.every(m => m.geometry.drawRange.count === Infinity));
  assert.deepEqual(site.roomMeshes.map(m => m.geometry.index.array), baseline);
  site.dispose();
  assert.equal(geometry, 3);
  assert.equal(materials, 3);
});

test('the rooms dissolve into each other, reverse from where they are and settle on ordinary materials', t => {
  const { site, residency, preparation, update, finish, play } = setup(t);
  const { seconds, maxStep } = settings.handoff;
  const shown = meshes => meshes.filter(mesh => mesh.visible).length;
  const standing = focus(first);
  preparation.ready = true;
  update();
  finish();
  update();
  const { state, handoff } = residency;
  const { coverage } = handoff;
  const all = [...state.meshes, ...state.exchange];
  assert.equal(coverage.value, 0);
  assert.deepEqual([shown(state.meshes), shown(state.exchange)], [0, state.exchange.length]);
  assert.ok(state.exchange.every(mesh => mesh.material.maskNode && mesh.material !== state.meshes[0].material));
  assert.ok(state.meshes.every(mesh => !mesh.material.maskNode));
  play(standing, seconds / 2);
  const half = coverage.value;
  assert.ok(half > 0.4 && half < 0.6);
  play(far, 0.06);
  assert.ok(coverage.value > 0 && coverage.value < half);
  assert.equal(residency.state, state);
  play(standing, seconds);
  assert.equal(coverage.value, 1);
  assert.deepEqual([shown(state.meshes), shown(state.exchange)], [3, 0]);
  play(far, 0.02);
  assert.deepEqual([shown(state.meshes), shown(state.exchange)], [0, state.exchange.length]);
  const before = coverage.value;
  update(far, 1e6);
  assert.ok(Math.abs(before - coverage.value - maxStep / seconds) < 1e-6, 'a long frame moves one bounded step');
  let disposed = 0;
  const copies = state.exchange.filter(mesh => mesh.userData.handoff < 0);
  for (const { geometry } of copies) geometry.addEventListener('dispose', () => disposed++);
  for (let now = 1e6; residency.state; now += 20) update(far, now, () => true);
  assert.equal(disposed, copies.length);
  assert.ok(all.every(mesh => mesh.parent === null));
  assert.ok(site.roomMeshes.every(m => m.geometry.drawRange.count === Infinity));
  const materials = new Set(state.exchange.map(mesh => mesh.material));
  update();
  finish();
  update();
  assert.ok(residency.state.exchange.every(mesh => materials.has(mesh.material)), 'a revisit reuses the compiled materials');
  let released = 0;
  for (const material of materials) material.addEventListener('dispose', () => released++);
  site.dispose();
  assert.equal(released, materials.size);
});

test('walking into the next house dissolves the last room before preparing the new one', t => {
  const { residency, preparation, calls, update, finish, play } = setup(t);
  preparation.ready = true;
  update();
  finish();
  update();
  play(focus(first));
  play(focus(second), settings.handoff.seconds / 2);
  assert.equal(residency.state.room.building, first);
  assert.equal(calls.length, 1);
  play(focus(second));
  assert.deepEqual([residency.state, residency.pending], [null, true]);
  update(focus(second));
  assert.equal(residency.state.room.building, second);
  assert.equal(calls.length, 2);
});

test('the departing copy holds exactly the triangles taken out of the shared batch', t => {
  const { site, residency, preparation, update, finish } = setup(t);
  const corners = ({ geometry: { index, attributes } }, start, count) => Array.from(index.array.slice(start, start + count), vertex =>
    Object.keys(attributes).sort().flatMap(name => {
      const { array, itemSize } = attributes[name];
      return [...array.slice(vertex * itemSize, (vertex + 1) * itemSize)];
    }));
  const room = site.roomIndex.rooms[0];
  const expected = room.ranges.map(({ slot, start, count }) => corners(site.roomMeshes[slot], start, count));
  preparation.ready = true;
  update();
  finish();
  update();
  const copies = residency.state.exchange.filter(mesh => mesh.userData.handoff < 0);
  assert.deepEqual(copies.map(mesh => corners(mesh, 0, Infinity)), expected);
});

test('a player who stops at the door keeps the settlement lane open until the frame is published', t => {
  const { residency, preparation, update, finish, play } = setup(t);
  preparation.ready = true;
  update(focus(first), 0, () => true);
  assert.equal(residency.pending, true);
  update();
  finish();
  update(focus(first), 1, () => true);
  assert.equal(residency.pending, true);
  update();
  assert.ok(residency.state.patch);
  assert.equal(residency.pending, false);
  play(focus(first));
  assert.ok(residency.handoff.settled, 'the dissolve needs no budget');
  play(far);
  assert.deepEqual([residency.state, residency.pending], [null, false]);
});

test('a streamed cell takes the detailed frame of its rooms with it', t => {
  const { site, residency, preparation, update, finish } = setup(t);
  preparation.ready = true;
  update();
  finish();
  update();
  const [a, b] = site.roomIndex.rooms;
  residency.releaseRooms(new Set([b]));
  assert.equal(residency.state.room, a);
  residency.releaseRooms(new Set([a]));
  assert.equal(residency.state, null);
  assert.ok(site.roomMeshes.every(m => m.geometry.drawRange.count === Infinity));
});

test('reversal and device changes reject late worker responses and cancel staged draws', t => {
  const { site, residency, preparation, pending, calls, update, finish } = setup(t);
  update();
  update(focus(second));
  assert.ok(calls[0].worker.stopped);
  finish(calls[0]);
  assert.equal(residency.state.waiting, true);
  finish();
  update(focus(second));
  assert.equal(pending.size, 6 + residency.state.room.ranges.length);
  preparation.renderer.backend.device = {};
  update(focus(second));
  assert.equal(pending.size, 0);
  assert.equal(calls.length, 3);
  finish();
  update(focus(second));
  site.dispose();
  assert.equal(pending.size, 0);
  assert.equal(site.paving.children.length, 0);
  assert.equal(residency.state, null);
});

test('memory pressure drops the detailed copy and releases the scan worker, then permits a revisit', t => {
  const { view, residency, preparation, calls, update, finish } = setup(t);
  preparation.ready = true;
  update();
  finish();
  update();
  assert.ok(residency.state.patch);
  view.terrainView.worldPartition.lastBudgetStatus = { rendererPressure: { active: true } };
  update();
  assert.equal(residency.state, null);
  assert.ok(calls[0].worker.stopped);
  view.terrainView.worldPartition.lastBudgetStatus = null;
  update();
  assert.equal(calls.length, 2);
  preparation.renderer._isDeviceLost = true;
  update();
  assert.equal(residency.state, null);
  preparation.renderer._isDeviceLost = false;
  update();
  assert.equal(calls.length, 3);
  preparation.disposed = true;
  update();
  assert.equal(residency.state, null);
});

for (const reason of ['timeout', 'worker error', 'bypass', 'oversize']) {
  test(reason + ' keeps the control and does not retry each frame', t => {
    const warn = t.mock.method(console, 'warn', () => {});
    const { site, residency, preparation, calls, update, finish } = setup(t);
    update();
    if (reason === 'timeout') update(focus(first), settings.residency.timeoutMs + 1);
    else if (reason === 'worker error') calls[0].worker.onerror({ message: 'failed' });
    else {
      preparation.ready = true;
      preparation.bypassed = reason === 'bypass';
      if (reason === 'oversize') residency.settings = { ...settings, residency: { ...settings.residency, maxBytes: 1 } };
      finish();
      update();
    }
    update();
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(calls.length, 1);
    assert.ok(site.roomMeshes.every(m => m.geometry.drawRange.count === Infinity));
    assert.equal(residency.state, null);
  });
}

test('a room that timed out is tried again after a pause, a bounded number of times', t => {
  t.mock.method(console, 'warn', () => {});
  const { calls, update } = setup(t);
  const { timeoutMs, retryMs, retries } = settings.residency;
  let now = 0;
  update(focus(first), now);
  for (let attempt = 1; attempt <= retries; attempt++) {
    update(focus(first), now += timeoutMs + 1);
    update(focus(first), now += retryMs * attempt - 1);
    assert.equal(calls.length, attempt, 'no try before the pause is over');
    update(focus(first), now += 1);
    assert.equal(calls.length, attempt + 1);
  }
  update(focus(first), now += timeoutMs + 1);
  for (let i = 0; i < 10; i++) update(focus(first), now += retryMs * (retries + 1));
  assert.equal(calls.length, retries + 1, 'no more tries once they are spent');

  const late = setup(t);
  late.update(focus(first), 0);
  late.update(focus(first), timeoutMs + 1);
  late.update(focus(first), timeoutMs + 1 + retryMs);
  late.finish();
  late.preparation.ready = true;
  late.update(focus(first), timeoutMs + 2 + retryMs);
  assert.ok(late.residency.state.patch, 'the second try lands');
  assert.equal(late.residency.state.room.timeouts, 0);
});
