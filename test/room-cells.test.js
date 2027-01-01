import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Group } from 'three/webgpu';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { settlementPreparationStatus } from '../src/editor/world/settlements/view/SettlementPreparationStatus.js';
import { prepareSurfaceJob } from '../src/editor/world/settlements/view/SettlementPreparationJobs.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';
import { SettlementView } from '../src/editor/world/settlements/view/SettlementView.js';
import { settlementDoorwayJob, settlementInteriorArrays } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { cellGap, interiorCells } from '../src/editor/world/settlements/view/interior/InteriorCells.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';
import { bakeFrame } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { InteriorResidency } from '../src/editor/world/settlements/view/interior/InteriorResidency.js';
import { InteriorRoomIndex } from '../src/editor/world/settlements/view/interior/InteriorRoomIndex.js';

const settings = yaml.load(readFileSync('config/qa/interior-cells.yaml', 'utf8'));
const detail = { ...yaml.load(readFileSync('config/interior-construction.yaml', 'utf8')),
  ...yaml.load(readFileSync('config/qa/interior-residency.yaml', 'utf8')),
  timber: yaml.load(readFileSync('config/qa/marlne-joinery.yaml', 'utf8')).timber };
const draw = { range: 60, hysteresis: 10 };
const building = (kind, x, z, yaw) => ({ kind, x, z, yaw, pad: 40, variant: 0, door: buildingDoor('granite-slate', kind, 0) });
const near = [building('tavern', 13, 12, 0), building('house', 40, 30, 1.1)];
const west = building('chapel', -300, 20, -2);
const plan = { buildings: [near[0], west, near[1]], profile: { rank: 2 } };
const centre = { x: 140200, z: -242320 };
const at = ({ x, z }, dx = 0) => ({ x: centre.x + x + dx, z: centre.z - z });
const bake = data => drainJob(interiorCellJob(data.buildings, data.props?.props ?? null, data.cellMetres));

/** Every triangle of every role with all its attributes, independent of batching. */
function triangles(groups) {
  const out = [];
  for (const group of groups) {
    const count = group.positions.length / 3;
    const fields = Object.entries(group).filter(([name, value]) => ArrayBuffer.isView(value) && name !== 'indices')
      .map(([, value]) => [value, value.length / count]);
    for (let i = 0; i < group.indices.length; i += 3) {
      const corners = [0, 1, 2].map(k => fields.flatMap(([value, size]) =>
        [...value.subarray(group.indices[i + k] * size, (group.indices[i + k] + 1) * size)]));
      out.push(group.materialKey + corners.flat().join());
    }
  }
  return out.sort();
}

function setup(t) {
  const calls = [], pending = new Set();
  const preparation = { settings: { enabled: true }, ready: true,
    requestMaterial(m) { pending.add(m); }, cancel(m) { pending.delete(m); }, isMaterialReady() { return this.ready; } };
  const streamer = new InteriorCellStreamer(settings, () => ({
    postMessage(data) { calls.push({ worker: this, data: structuredClone(data) }); },
    terminate() { this.stopped = true; },
  }));
  const released = [];
  const site = Object.assign(Object.create(SettlementSite.prototype), {
    id: 8, centre, plan, paving: new Group(), props: null, surfaces: {}, pavingArrays: [], cellStreamer: streamer,
    residency: { release() {}, releaseRooms: rooms => released.push(...rooms) }, roomIndex: new InteriorRoomIndex(),
    getDrawPreparation: () => null, releaseSurfaces() {},
  });
  streamer.attach(site);
  site.interiorArrays = drainJob(settlementDoorwayJob(plan, null, settings.cells.size));
  site.installPaving();
  const view = { terrainView: { drawPreparation: preparation, worldPartition: {}, interiorCells: streamer },
    sites: new Map([[8, site]]), predictor: { vx: 0, vz: 0 } };
  const update = (focus = at(near[0]), now = 0, yieldNow = () => false) => streamer.update(view, focus, now, draw, yieldNow);
  const finish = (call = calls.at(-1)) => call.worker.onmessage({ data: { token: call.data.token, baked: bake(call.data), ms: 1 } });
  const cell = room => site.interiorCells.find(c => c.buildings.includes(room));
  t.after(() => { site.dispose(); streamer.reset(); });
  return { site, streamer, view, preparation, pending, calls, released, update, finish, cell };
}

test('cells and street doorways together hold exactly the whole-town geometry', () => {
  const cells = interiorCells(plan.buildings, settings.cells.size);
  assert.deepEqual(cells.flatMap(c => c.buildings).length, plan.buildings.length);
  const baked = cells.map(c => bake({ buildings: c.buildings, cellMetres: settings.cells.size }));
  const parts = [...drainJob(settlementDoorwayJob(plan)), ...baked.flatMap(b => b.groups)];
  assert.deepEqual(triangles(parts), triangles(settlementInteriorArrays(plan)));
  for (const { groups, bounds } of baked) for (const [i, group] of groups.entries()) {
    const { boundingSphere } = drainJob(prepareSurfaceJob(group));
    assert.deepEqual(bounds[i], { center: boundingSphere.center.toArray(), radius: boundingSphere.radius });
  }
});

test('cell bounds cover every vertex, so a room is loaded before it can be drawn', () => {
  for (const cell of interiorCells(plan.buildings, settings.cells.size)) {
    for (const { positions } of bake({ buildings: cell.buildings, cellMetres: settings.cells.size }).groups) {
      for (let i = 0; i < positions.length; i += 3) assert.ok(cellGap(cell, positions[i], positions[i + 2]) < 0.5);
    }
  }
});

test('an approach requests the near cell only, keeps it hidden until prepared and reports readiness', t => {
  const { site, streamer, view, preparation, pending, calls, update, finish, cell } = setup(t);
  const doorways = site.paving.children.length;
  assert.equal(site.interiorMeshes.length, 0);
  update(at(near[0], 500));
  assert.deepEqual([calls.length, streamer.pending], [0, false]);
  update(at(near[0]), 0, () => true);
  assert.equal(calls.length, 1, 'the worker does not wait for frame budget');
  assert.deepEqual([streamer.needed, streamer.pending], [1, true]);
  preparation.ready = false;
  finish();
  update();
  assert.ok(pending.size > 0);
  assert.ok([...pending].every(mesh => mesh.parent.visible === false));
  assert.equal(site.interiorMeshes.length, 0);
  preparation.ready = true;
  update();
  update();
  assert.deepEqual([streamer.needed, streamer.pending, calls.length], [0, false, 1]);
  const { meshes } = cell(near[0]);
  assert.equal(site.paving.children.length, doorways + meshes.length);
  assert.deepEqual(site.interiorMeshes, meshes);
  assert.deepEqual(site.roomIndex.rooms.map(room => room.building), near);
  assert.equal(cell(west).meshes, null);
  assert.ok(streamer.residentBytes > 0);
  view.sites.get(8).cullInteriors(at(near[0]), draw.range, draw.hysteresis);
  assert.ok(meshes.every(mesh => mesh.visible && mesh.userData.interiorCell === cell(near[0]).key));
  assert.ok(site.doorwayPanels.some(panel => !panel.visible));
  update(at(west));
  finish();
  update(at(west));
  site.cullInteriors(at(west), draw.range, draw.hysteresis);
  assert.ok(site.doorwayPanels.some(panel => panel.userData.interiorCell === cell(west).key));
  for (const panel of site.doorwayPanels) assert.equal(panel.visible, panel.userData.interiorCell !== cell(west).key);
});

test('settlement work and readiness wait for rooms in range', t => {
  const { view, streamer, update, finish } = setup(t);
  const full = Object.assign(view, { enabled: true, skyline: { pending: 0, getPreparationStatus: () => ({ ready: true }) },
    registry: { pending: 0 }, plans: { pending: 0 }, pool: { entries: new Map(), pending: 0, uncompiled: [], compiling: 0, unrevealed: [] } });
  const pendingWork = () => Boolean(SettlementView.prototype.hasPendingWork.call(full));
  update();
  assert.equal(pendingWork(), true);
  assert.deepEqual([settlementPreparationStatus(full).ready, settlementPreparationStatus(full).rooms], [false, 1]);
  finish();
  update();
  update();
  assert.equal(streamer.active, null);
  assert.equal(pendingWork(), false);
  assert.equal(settlementPreparationStatus(full).ready, true);
  // The game's own refined room: dropped here, it stays half staged until it times out.
  full.playableRooms = { pending: true };
  assert.equal(pendingWork(), true);
});

test('leaving frees geometry once, keeps shared materials and permits a revisit', t => {
  const { site, streamer, released, calls, update, finish, cell } = setup(t);
  update();
  finish();
  update();
  const { meshes, rooms } = cell(near[0]);
  const materials = new Set(meshes.map(mesh => mesh.material));
  let geometry = 0, material = 0;
  for (const mesh of meshes) mesh.geometry.addEventListener('dispose', () => geometry++);
  for (const m of materials) m.addEventListener('dispose', () => material++);
  const { minX, maxX } = cell(near[0]);
  const edge = gap => ({ x: centre.x + maxX + gap, z: centre.z - near[0].z });
  assert.ok(maxX > minX);
  update(edge(settings.cells.leave - 1));
  assert.equal(geometry, 0);
  update(edge(settings.cells.leave + 1));
  assert.deepEqual([geometry, material, streamer.residentBytes], [meshes.length, 0, 0]);
  assert.deepEqual(released, rooms);
  assert.deepEqual([site.interiorMeshes.length, site.roomIndex.rooms.length], [0, 0]);
  update();
  assert.equal(calls.length, 2);
  finish();
  update();
  assert.ok(cell(near[0]).meshes.every(mesh => materials.has(mesh.material)));
  site.dispose();
  assert.equal(material, materials.size);
  assert.equal(streamer.residentBytes, 0);
});

test('one detailed room works on a streamed cell and leaves with it', t => {
  const { site, streamer, view, preparation, update, finish, cell } = setup(t);
  const bakes = [];
  const residency = site.residency = new InteriorResidency(detail, () => ({ postMessage(data) { bakes.push({ worker: this, data }); }, terminate() {} }));
  site.settlement = { id: 8 };
  site.roomIndex = residency.index(site, { seed: 56 }, 2);
  Object.assign(preparation, { renderer: { backend: { device: {} } }, isMaterialPrepared: () => true });
  const step = focus => {
    update(focus);
    residency.update({ ...view, sites: view.sites }, focus, null, 0, () => false);
  };
  step(at(near[0]));
  assert.equal(residency.state, undefined, 'nothing to refine before the standard room exists');
  finish();
  step(at(near[0]));
  step(at(near[0]));
  const [{ worker, data }] = bakes;
  worker.onmessage({ data: { token: data.token, groups: bakeFrame(data, null), ms: 1 } });
  step(at(near[0]));
  assert.equal(residency.state.room.building, near[0]);
  const { meshes } = cell(near[0]);
  const standard = site.paving.children.length - residency.state.meshes.length - residency.state.exchange.length;
  assert.equal(meshes.filter(mesh => Number.isFinite(mesh.geometry.drawRange.count)).length, 3);
  update(at(west));
  assert.equal(residency.state, null);
  assert.equal(site.paving.children.length, standard - meshes.length);
  assert.equal(streamer.residentBytes, 0);
});

test('a teleport drops staged draws and late results', t => {
  const { site, streamer, preparation, pending, calls, update, finish, cell } = setup(t);
  const doorways = site.paving.children.length;
  preparation.ready = false;
  update();
  finish();
  update();
  assert.ok(pending.size > 0);
  update(at(west));
  assert.equal(pending.size, 0);
  assert.equal(site.paving.children.length, doorways);
  assert.equal(calls.length, 2);
  update(at(near[0]));
  finish(calls[1]);
  assert.equal(streamer.active.cell, cell(near[0]));
  assert.equal(streamer.active.job, null, 'the result of the other cell is not installed here');
  site.dispose();
  assert.equal(streamer.active, null);
  finish(calls[2]);
  assert.equal(site.paving.children.length, 0);
});

test('prefetch follows velocity, and pressure falls back to the drawn range', t => {
  const { view, streamer, calls, update, finish, cell } = setup(t);
  const { maxX } = cell(near[0]);
  const beyond = { x: centre.x + maxX + settings.cells.load + 5, z: centre.z - near[0].z };
  update(beyond);
  assert.equal(calls.length, 0);
  view.predictor.vx = -6;
  view.terrainView.worldPartition.lastBudgetStatus = { pauseSpeculativeWorkers: true };
  update(beyond);
  assert.equal(calls.length, 0);
  view.terrainView.worldPartition.lastBudgetStatus = null;
  update(beyond);
  assert.equal(calls.length, 1);
  finish();
  update(beyond);
  assert.ok(cell(near[0]).meshes);
  view.terrainView.worldPartition.lastBudgetStatus = { overSoftMemory: true };
  update(beyond);
  assert.equal(cell(near[0]).meshes, null);
  assert.equal(streamer.residentBytes, 0);
  update(at(near[0]));
  assert.equal(calls.length, 2, 'rooms that would be drawn still load under pressure');
});

for (const reason of ['worker error', 'bake error', 'timeout']) {
  test(reason + ' builds the same rooms in frame slices', t => {
    const warn = t.mock.method(console, 'warn', () => {});
    const { streamer, calls, update, cell } = setup(t);
    update();
    const [{ worker, data }] = calls;
    if (reason === 'worker error') worker.onerror({ message: 'failed' });
    else if (reason === 'bake error') worker.onmessage({ data: { token: data.token, error: 'failed' } });
    let now = reason === 'timeout' ? settings.cells.timeoutMs + 1 : 0;
    let slices = 0;
    for (; streamer.active && slices < 1000; slices++) {
      let steps = 0;
      update(at(near[0]), now++, () => steps++ > 0);
    }
    assert.ok(slices > near.length, 'one step per slice');
    assert.equal(warn.mock.callCount(), 1);
    assert.ok(worker.stopped);
    const expected = bake(data).groups;
    assert.deepEqual(cell(near[0]).meshes.map(mesh => mesh.geometry.attributes.position.array), expected.map(g => g.positions));
  });
}
