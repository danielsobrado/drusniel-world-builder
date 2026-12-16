import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Ray, Vector3 } from 'three/webgpu';
import { drawTavernFrame } from '../src/editor/performance/qa/tavern/TavernFrame.js';
import { tavernBatches } from '../src/editor/performance/qa/tavern/TavernGeometry.js';
import { tavernLayout } from '../src/editor/performance/qa/tavern/TavernLayout.js';
import { tavernCameras } from '../src/editor/performance/qa/tavern/TavernCameras.js';
import { HOUSE_SHELL } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { hewnTimber } from '../src/editor/world/settlements/view/interior/HewnTimber.js';
import { joinedCounter } from '../src/editor/world/settlements/view/interior/JoinedCounter.js';
import { JOIST_DROP } from '../src/editor/world/settlements/view/interior/HearthLayout.js';
import { seeded } from '../src/editor/world/settlements/view/interior/RoomPlan.js';

const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json'));
const { building } = control.rooms.find(r => r.building.kind === 'tavern');
const config = id => yaml.load(readFileSync('config/qa/marlne-' + id + '.yaml', 'utf8'));
const settings = config('tavern'), joinery = { ...config('surfaces'), ...config('joinery') };
const construction = yaml.load(readFileSync('config/interior-construction.yaml', 'utf8'));
const study = { ...joinery, ...config('frame'), frame: { ...construction.frame, ...config('frame').frame } };
const { frame, timber } = study;
const room = tavernLayout(building, settings, 'open');
const doorTop = building.door.height - HOUSE_SHELL.floorOffset;
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' vs ' + y);

function build(draw, maxVertices, transform = { x: 0, z: 0, yaw: 0 }) {
  const b = new InteriorBuilder({ maxVertices });
  b.enter(transform);
  draw(b);
  return b.arrays();
}

function faces(groups) {
  const result = [];
  for (const { indices, positions, uvs, normals, materialKey } of groups) {
    assert.ok(uvs.every(Number.isFinite));
    for (let i = 0; i < indices.length; i += 3) {
      const points = [], sum = new Vector3();
      for (const j of indices.subarray(i, i + 3)) {
        const n = new Vector3().fromArray(normals, j * 3);
        close(n.length(), 1);
        sum.add(n);
        points.push(new Vector3().fromArray(positions, j * 3));
      }
      const [a, b, c] = points;
      assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).dot(sum) > 0, materialKey + ' winding at ' + i);
      result.push(points);
    }
  }
  return result;
}

test('hewn section keeps its bearing cuts, longitudinal grain and mirrored winding across batch splits', () => {
  const draw = (b, seed = 92) => hewnTimber(b.use('wood'), [-2, 0, 0], [2, 0, 0], [0, 1, 0],
    0.16, 0.2, frame.profile, timber, seeded(seed));
  const [whole] = build(draw);
  const surface = faces([whole]);
  const edges = new Map();
  for (const tri of surface) for (const [i, p] of tri.entries()) {
    assert.ok(Math.abs(p.y) < 0.100001);
    const key = [p.toArray().join(), tri[(i + 1) % 3].toArray().join()].sort().join('|');
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  assert.ok([...edges.values()].every(n => n === 2));
  for (const x of [-2, 2]) {
    const cut = surface.flat().filter(p => p.x === x);
    close(Math.max(...cut.map(p => p.y)), 0.1);
    close(Math.min(...cut.map(p => p.y)), -0.1);
    close(Math.max(...cut.map(p => p.z)), 0.08);
  }
  close(whole.uvs[19] - whole.uvs[1], timber.grainScale * 4 / Math.ceil(4 / frame.profile.span));
  assert.notDeepEqual(whole.positions, build(b => draw(b, 94))[0].positions);
  const transform = { x: -18, z: -13, yaw: 1.08 };
  const expected = faces(build(draw, undefined, transform));
  for (const limit of [4, 17, 53]) {
    const split = build(draw, limit, transform);
    assert.ok(split.every(g => g.positions.length <= 3 * limit));
    assert.deepEqual(faces(split), expected);
  }
});

function intersections(tris, origin, direction, range) {
  const ray = new Ray(new Vector3(...origin), new Vector3(...direction));
  const hit = new Vector3();
  return tris.some(tri => ray.intersectTriangle(...tri, false, hit) && hit.distanceTo(ray.origin) <= range);
}

for (const state of ['open', 'closed']) {
  test('street and store clearances, continuous backing and headroom with store ' + state, () => {
    const layout = tavernLayout(building, settings, state);
    const { hall, height, start, end } = layout;
    const groups = build(b => drawTavernFrame(b, layout, 0, height, doorTop, study));
    const tris = faces(groups);
    for (const y of [0.01, 0.64, 1.7, settings.partition.height - 0.001]) {
      for (const z of [start + 0.001, settings.partition.centre, end - 0.001]) {
        assert.equal(intersections(tris, [1.4, y, -z], [1, 0, 0], 0.65), state === 'closed');
      }
    }
    for (const x of [hall.doorLeft + 0.001, 0, hall.doorRight - 0.001]) {
      assert.equal(intersections(tris, [x, doorTop - 0.001, -1.9], [0, 0, -1], 0.6), false);
      assert.ok(intersections(tris, [x, doorTop + 0.008, -1.9], [0, 0, -1], 0.6));
    }
    for (const z of [hall.back + 0.001, -1.8, 0, 1.6, hall.inner - 0.001]) {
      for (const y of [-0.025, 0.35, 1.22, height - 0.001]) {
        assert.ok(intersections(tris, [-2.9, y, -z], [-1, 0, 0], 0.351), 'wall at ' + [y, z]);
      }
    }
    for (const p of tris.flat()) {
      if (p.x > hall.x0 + 0.23 && p.x < hall.x1 - 0.15 && -p.z > hall.back + 0.15 && -p.z < hall.inner - 0.15) {
        assert.ok(p.y >= height - JOIST_DROP - 1e-6 && p.y <= height + 1e-6);
      }
    }
  });
}

test('fitted service counter stays within its solid with flat worktop and recessed panels', () => {
  const piece = room.pieces.find(p => p.type === 'counter');
  const [x0, x1, z0, z1] = piece.solid;
  const tris = faces(build(b => joinedCounter(b, piece, 0, study, 103)));
  const points = tris.flat();
  close(Math.max(...points.map(p => p.y)), frame.counter.height);
  for (const p of points) assert.ok(p.x >= x0 - 1e-6 && p.x <= x1 + 1e-6 && -p.z >= z0 - 1e-6 && -p.z <= z1 + 1e-6);
  assert.ok(points.some(p => Math.abs(x1 - frame.counter.inset - frame.counter.recess - p.x) < 1e-6));
});

test('frame study is repeatable and preserves the controls, portal solids, swatches and side pane', () => {
  const original = structuredClone(room), baseline = tavernBatches(room, null, joinery);
  const groups = tavernBatches(room, null, study);
  assert.deepEqual(room, original);
  assert.deepEqual(groups, tavernBatches(room, null, study));
  assert.deepEqual(tavernBatches(room, null, joinery), baseline);
  assert.deepEqual(groups.map(g => g.materialKey).sort(), baseline.map(g => g.materialKey).sort());
  for (const group of baseline) {
    if (['wood', 'stone', 'plaster', 'plain'].includes(group.materialKey)) continue;
    assert.deepEqual(groups.find(g => g.materialKey === group.materialKey), group);
  }
  const poses = tavernCameras(control, settings, study);
  for (const name of Object.keys(study.views)) assert.ok(Number.isFinite(poses[name].pitch));
  for (const [key, value] of [['pitch', 0], ['plate', 0.2], ['profile', { ...frame.profile, twist: Infinity }],
    ['slider', { ...frame.slider, widths: [0.7] }], ['stone', { ...frame.stone, seam: 0.5 }]]) {
    assert.throws(() => tavernBatches(room, null, { ...study, frame: { ...frame, [key]: value } }), /Invalid|exceeds/);
  }
});
