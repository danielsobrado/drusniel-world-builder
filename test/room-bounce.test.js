import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { addRoom, houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';
import { RoomBounce, validateBounce } from '../src/editor/world/settlements/view/interior/RoomBounce.js';
import { seeded } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { RoomSurfaces } from '../src/editor/world/settlements/view/interior/RoomSurfaces.js';
import { RoomTracer } from '../src/editor/world/settlements/view/interior/RoomTracer.js';

const load = name => yaml.load(readFileSync('config/qa/' + name + '.yaml', 'utf8'));
const { bounce } = load('interior-bounce');
const building = (kind, x = 20, yaw = 0.4) => ({ kind, x, z: 12, yaw, pad: 40, variant: 0, door: buildingDoor('granite-slate', kind, 0) });
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

/** A closed box seen from inside, every face with its own reflectance. */
function closedBox(colors) {
  const surfaces = new RoomSurfaces({ plain: 1 });
  surfaces.enter({ x: 0, z: 0, yaw: 0 });
  surfaces.wall(-2, -2, 2, -2, 0, 3, [0, 1], colors.back ?? colors.all);
  surfaces.wall(-2, 2, 2, 2, 0, 3, [0, -1], colors.all);
  surfaces.wall(-2, -2, -2, 2, 0, 3, [1, 0], colors.left ?? colors.all);
  surfaces.wall(2, -2, 2, 2, 0, 3, [-1, 0], colors.all);
  surfaces.slab(-2, 2, -2, 2, 0, true, colors.all);
  surfaces.slab(-2, 2, -2, 2, 3, false, colors.all);
  return surfaces;
}

test('the tracer finds the same surfaces as three-mesh-bvh in a furnished room', () => {
  const tavern = building('tavern');
  const surfaces = new RoomSurfaces(bounce.reflectance);
  addRoom(surfaces, tavern, houseShell(tavern), null);
  const { positions, indices } = surfaces;
  const geometry = new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(indices), 1));
  geometry.setAttribute('position', new BufferAttribute(Float64Array.from(positions), 3));
  const reference = new MeshBVH(geometry), tracer = new RoomTracer(positions, indices);
  const { x0, x1, back, inner } = houseShell(tavern);
  const random = seeded(3), ray = new Ray();
  let hits = 0;
  for (let i = 0; i < 3000; i++) {
    ray.origin.set(x0 + (x1 - x0) * random(), 40.1 + random() * 2.2, back + (inner - back) * random());
    // Axis-aligned rays are the ones a slab test gets wrong.
    ray.direction.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    if (i % 10 === 0) ray.direction.set(i % 3 === 0 ? 1 : 0, i % 3 === 1 ? -1 : 0, i % 3 === 2 ? 1 : 0);
    const expected = reference.raycastFirst(ray, DoubleSide, 1e-4);
    const found = tracer.cast(...ray.origin.toArray(), ...ray.direction.toArray());
    assert.equal(found, Boolean(expected));
    if (!found) continue;
    hits += 1;
    near(tracer.distance, expected.distance, 1e-6);
  }
  assert.ok(hits > 2900);
  assert.equal(new RoomTracer([], []).cast(0, 0, 0, 1, 0, 0), false);
});

test('an evenly lit closed room returns exactly its reflectance, and its own colour is not applied twice', () => {
  const surfaces = closedBox({ all: [0.5, 0.25, 0.1] });
  const room = new RoomBounce(surfaces, () => [1, 1, 1, 1, 0.5, 0], { patch: 0.2, rays: 16 });
  for (const [point, n] of [[[0, 0, 0], [0, 1, 0]], [[-2, 1, 1], [1, 0, 0]], [[0.3, 3, -1], [0, -1, 0]], [[1, 2, -2], [0, 0, 1]]]) {
    const light = room.at(point, n);
    const grey = 0.5 * 0.2126 + 0.25 * 0.7152 + 0.1 * 0.0722;
    [0.5, 0.25, 0.1, grey, grey / 2, 0].forEach((value, channel) => near(light[channel], value));
  }
});

test('a red wall colours the floor beside it more than the floor across the room', () => {
  const room = new RoomBounce(closedBox({ all: [0.5, 0.5, 0.5], left: [0.5, 0, 0] }), () => [1, 1, 1, 0, 0, 0], { patch: 0.2, rays: 64 });
  const redness = x => { const [r, g] = room.at([x, 0, 0], [0, 1, 0]); return r / g; };
  assert.ok(redness(-1.7) > 1.3);
  assert.ok(redness(-1.7) > redness(0) && redness(0) > redness(1.7));
});

test('light does not pass a wall, and a room without any stays dark', () => {
  const surfaces = closedBox({ all: [0.8, 0.8, 0.8] });
  const lit = point => point[0] > 100 ? [9, 9, 9, 9, 9, 9] : [0, 0, 0, 0, 0, 0];
  const far = surfaces.positions.length / 3;
  for (let i = 0; i < far; i++) surfaces.positions.push(surfaces.positions[i * 3] + 200, surfaces.positions[i * 3 + 1], surfaces.positions[i * 3 + 2]);
  surfaces.normals.push(...surfaces.normals);
  surfaces.reflectance.push(...surfaces.reflectance);
  surfaces.indices.push(...surfaces.indices.map(index => index + far));
  const room = new RoomBounce(surfaces, lit, { patch: 0.2, rays: 64 });
  assert.deepEqual([...room.at([0, 0, 0], [0, 1, 0])], [0, 0, 0, 0, 0, 0]);
  near(room.at([200, 0, 0], [0, 1, 0])[0], 7.2);
});

test('a baked room keeps its geometry and tint, repeats exactly and leaves glass and flames alone', () => {
  const plan = [building('tavern'), building('chapel', 45, -1.2)];
  const bake = settings => drainJob(interiorCellJob(plan, null, 64, settings)).groups;
  const standard = bake(null), first = bake(bounce), second = bake(bounce);
  assert.deepEqual(first, second);
  let changed = 0;
  for (const [i, group] of first.entries()) {
    const before = standard[i];
    for (const field of ['materialKey', 'positions', 'normals', 'uvs', 'indices', 'colors']) assert.deepEqual(group[field], before[field], field);
    assert.ok(group.fire.every(value => Number.isFinite(value) && value >= 0));
    if (group.materialKey === 'flame' || group.materialKey === 'sparks') assert.deepEqual(group.fire, before.fire);
    else if (group.fire.some((value, at) => value !== before.fire[at])) changed += 1;
  }
  assert.ok(changed >= 3);
});

test('the bounce survives the occlusion in the tint unchanged', () => {
  const builder = new InteriorBuilder({ bounce });
  builder.enter({ x: 0, z: 0, yaw: 0 }, [], () => 0.5);
  builder.bounce = { at: () => [0.2, 0.1, 0.05, 0, 0, 0] };
  builder.use('wood').tri([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 1, 1]);
  const [group] = builder.arrays();
  [0.2, 0.1, 0.05].forEach((value, channel) => near(group.fire[channel] * 0.5, value, 1e-6));
});

test('a store without a fire gets no warm light from the bounce', () => {
  const store = building('warehouse');
  const builder = new InteriorBuilder({ bounce });
  const { lights } = addRoom(builder, store, houseShell(store), null);
  assert.ok(lights.every(light => light.sky));
  for (const group of builder.arrays()) if (group.materialKey !== 'flame') assert.ok(group.fire.every(value => value === 0));
});

test('settings are checked and travel to the worker, where the standard mode sends none', () => {
  assert.throws(() => validateBounce({ ...bounce, rays: 0 }));
  assert.throws(() => validateBounce({ ...bounce, patch: NaN }));
  assert.throws(() => validateBounce({ ...bounce, reflectance: { wood: 1.2 } }));
  for (const settings of [null, bounce]) {
    const sent = [];
    const streamer = new InteriorCellStreamer(load('interior-cells'), () => ({ postMessage: data => sent.push(structuredClone(data)), terminate() {} }), settings);
    streamer.start({ props: null }, { buildings: [] }, null, 0);
    assert.deepEqual(sent[0].bounce, settings);
    streamer.reset();
  }
});
