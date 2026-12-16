import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import yaml from 'js-yaml';
import { readProps } from './lib/interior-review/baseline.mjs';
import { reviewWorld } from './lib/interior-review/world.mjs';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { settlementInteriorJob } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { interiorConstruction } from '../src/editor/world/settlements/view/interior/InteriorConstruction.js';
import { interiorContext, interiorFinish } from '../src/editor/world/settlements/view/interior/InteriorFinish.js';
import { bakeFrame } from '../src/editor/world/settlements/view/interior/InteriorFrameBake.js';
import { selectPortal } from '../src/editor/world/settlements/view/interior/InteriorPortal.js';
import { excludeRoom, frameRole, InteriorRoomIndex } from '../src/editor/world/settlements/view/interior/InteriorRoomIndex.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const settings = { ...load('interior-construction'), ...load('qa/interior-residency'), timber: load('qa/marlne-joinery').timber };
const props = await readProps();
const { plan, fixture, provider, settlement, town } = reviewWorld();
const source = { plan, settlement, generator: provider.terrainView.worldStore.generator, tileSize: town.tileSize };
const factory = interiorConstruction(source, settings);
const index = new InteriorRoomIndex();
const site = { pavingReady: true, centre: town.centre, roomIndex: index };
const sites = [site];
const still = { vx: 0, vz: 0 };
const cost = groups => ({
  batches: groups.length,
  triangles: groups.reduce((sum, group) => sum + group.indices.length / 3, 0),
  bytes: groups.flatMap(Object.values).reduce((sum, a) => sum + (ArrayBuffer.isView(a) ? a.byteLength : 0), 0),
});
const build = (buildings, recipe, table) => drainJob(settlementInteriorJob({ buildings }, props, recipe, table));
const target = plan.buildings[fixture.rooms.find(r => r.kind === 'tavern').index];
build([target], factory);
const start = performance.now();
const base = build(plan.buildings, null, index);
console.log('Standard with ranges', cost(base), 'generation ms', performance.now() - start);
const meshes = base.map(group => ({ geometry: new BufferGeometry().setIndex(new BufferAttribute(group.indices, 1)) }));
const ranges = index.rooms.flatMap(room => room.ranges);
console.log('Rooms', index.rooms.length, 'ranges', ranges.length);
for (const [slot, group] of base.entries()) {
  if (!frameRole(group.materialKey)) continue;
  let offset = 0;
  for (const range of ranges) if (range.slot === slot) {
    assert.equal(range.start, offset);
    offset += range.count;
  }
  assert.equal(offset, group.indices.length);
}

function pose({ building, cos, sin }, x, z) {
  return { x: town.centre.x + building.x + cos * x + sin * z, z: town.centre.z - building.z + sin * x - cos * z };
}
const poses = index.rooms.map(room => {
  const { x0, x1, inner, back, doorLeft, doorRight, front } = room.shell;
  const entry = pose(room, (doorLeft + doorRight) / 2, (inner + front) / 2);
  assert.equal(selectPortal(sites, entry, null, still, null, settings.residency), room);
  return pose(room, (x0 + x1) / 2, (back + inner) / 2);
});
for (let i = 0; i < poses.length; i++) {
  assert.equal(selectPortal(sites, poses[i], null, still, null, settings.residency)?.building, index.rooms[i].building);
}
function measure(count, work) {
  const values = [];
  for (let i = 0; i < count; i++) {
    const t = performance.now();
    work(i);
    values.push((performance.now() - t) * 1000);
  }
  values.sort((a, b) => a - b);
  return { medianUs: values[Math.floor(count / 2)], p95Us: values[Math.floor(count * 0.95)] };
}
console.log('Select', measure(10000, i => selectPortal(sites, poses[i % poses.length], null, still, null, settings.residency)));
let maxBytes = 0;
console.log('Exclude + restore', measure(1000, i => {
  const patch = excludeRoom(meshes, index.rooms[i % index.rooms.length].ranges);
  maxBytes = Math.max(maxBytes, patch.bytes);
  patch.restore();
}), 'max index bytes one way', maxBytes);

const room = index.rooms.find(r => r.building === target);
const frame = bakeFrame({ building: target, recipe: interiorFinish(target, interiorContext(source), settings),
  limits: settings.finish }, props);
const patch = excludeRoom(meshes, room.ranges);
console.log('Nearby frame', cost(frame), 'backup bytes', patch.bytes, 'replaced triangles',
  room.ranges.reduce((n, r) => n + r.count / 3, 0));
patch.restore();
const neighbours = index.rooms.map(r => r.building)
  .filter(b => b !== target && Math.sign(b.x) === Math.sign(target.x) && Math.sign(b.z) === Math.sign(target.z))
  .sort((a, b) => Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z)).slice(0, 3);
const together = build([target, ...neighbours], null);
const detailed = build([target], factory);
const separate = [...build(neighbours, null), ...detailed];
assert.deepEqual(frame, detailed.filter(g => frameRole(g.materialKey)));
console.log('Shared street', cost(together), 'independent doorway', cost(separate));
const begin = performance.now();
console.log('Whole town detail', cost(build(plan.buildings, factory)), 'generation ms', performance.now() - begin);
