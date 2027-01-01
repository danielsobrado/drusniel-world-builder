import test from 'node:test';
import assert from 'node:assert/strict';
import { trafficRoutes, wearPlan, CAPACITY } from '../src/editor/world/settlements/view/interior/RoomWearPlan.js';
import { coursedPlinth } from '../src/editor/world/settlements/view/interior/CoursedPlinth.js';
import { hewnTimber } from '../src/editor/world/settlements/view/interior/HewnTimber.js';

const room = { x0: -3, x1: 3, back: -3, inner: 3, doorLeft: -0.5, doorRight: 0.5 };
const settings = { clearance: 0.22, cell: 0.24 };
const bed = { solid: [-1, 1, -3, -2, 0.5] };

test('wear routes use the opening, avoid solid partitions and skip unreachable destinations', () => {
  const wing = [-3, 1, -0.2, 0.2, 3];
  const routes = trafficRoutes(room, [bed], wing, settings);
  assert.ok(routes.some(([, , , z]) => z < -1.4));
  for (const [x, z, u, v] of routes) {
    if (Math.min(z, v) <= wing[3] && Math.max(z, v) >= wing[2]) assert.ok(Math.min(x, u) > wing[1]);
  }
  const blocked = trafficRoutes(room, [bed], [-3, 3, -0.2, 0.2, 3], settings);
  assert.ok(blocked.every(([, , , z]) => z > 0));
});

test('wear inputs are deterministic, bounded, floor-relative and exclude daylight', () => {
  const plan = { pieces: [bed], lights: [
    { sky: true, strength: 1, at: [0, 1, 0] }, { strength: 3, at: [2, 0.5, -1] },
  ] };
  const recipe = { seed: 914, moisture: 0.5, dirt: 0.25, wear: 0.75, quality: 0.5 };
  const bases = Array.from({ length: CAPACITY + 20 }, (_, i) => ({ y: 10 + i % 2, points: [0, 1, 1, 2] }));
  const bake = () => wearPlan(plan, recipe, room, { bases }, 10, settings);
  const data = bake();
  assert.deepEqual(data, bake());
  assert.equal(data[1], CAPACITY);
  assert.equal(data[2], 1);
  assert.deepEqual([...data.slice(-4)], [2, -1, 0.5, 1]);
  const at = 8 + data[0] * 4;
  assert.deepEqual([...data.slice(at, at + 8)], [0, 1, 0, 1, 0, 1, 1, 1]);
  assert.ok(data.every(Number.isFinite));
});

test('stone chips leave the backing intact and close every new cut', () => {
  const faces = [];
  const b = { use() { return this; }, quad() {}, smoothFace(p, n) { faces.push(p); assert.ok(n.flat().every(Number.isFinite)); } };
  const spec = { courses: [0.35], seam: 0.01, projection: [0.03, 0.04], width: 1,
    rock: [1, 1, 1], mortar: [1, 1, 1], cut: 0.02, scale: 1, chipRate: 1, chipSize: 0.03 };
  for (const seed of [0.1, 0.3, 0.6, 0.9]) {
    faces.length = 0;
    coursedPlinth(b, (x, y, z = 0) => [x, y, z], [0, 0, 1], 1, 0, spec, () => seed);
    const edges = new Map();
    for (const face of faces) face.forEach((p, i) => {
      const q = face[(i + 1) % face.length];
      if (p[2] === 0 && q[2] === 0) return;
      const key = [p.join(), q.join()].sort().join('/');
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
    assert.equal(faces.length, 7);
    assert.ok([...edges.values()].every(count => count === 2));
  }
});

test('hewn edges retain the same end cuts and vertex count', () => {
  function sweep(chipRate) {
    const points = [];
    const b = { batches: { maxVertices: 500 }, reserveVertices: () => 0, group: { indices: [] },
      vertex(p) { points.push(p); } };
    hewnTimber(b, [0, 0, 0], [0, 2, 0], [0, 0, 1], 0.15, 0.15,
      { span: 0.5, bevel: 0.003, bow: 0, twist: 0, taper: 0, chipRate, chipSize: 0.033 },
      { frame: [1, 1, 1], grainScale: 1, boardTone: [1, 1] }, () => 0.5, { caps: false });
    return points;
  }
  const intact = sweep(0), aged = sweep(1);
  assert.equal(aged.length, intact.length);
  assert.deepEqual(aged.slice(0, 9), intact.slice(0, 9));
  assert.deepEqual(aged.slice(-9), intact.slice(-9));
  assert.notDeepEqual(aged, intact);
});
