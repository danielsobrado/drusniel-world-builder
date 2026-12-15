import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Ray, Vector3 } from 'three/webgpu';
import { tavernBatches } from '../src/editor/performance/qa/tavern/TavernGeometry.js';
import { tavernLayout } from '../src/editor/performance/qa/tavern/TavernLayout.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { joinedBoards } from '../src/editor/world/settlements/view/interior/JoinedBoards.js';
import { seeded } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { drawTrestle } from '../src/editor/world/settlements/view/interior/TrestleFurniture.js';

const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json'));
const config = name => yaml.load(readFileSync(`config/qa/marlne-${name}.yaml`, 'utf8'));
const settings = config('tavern'), surfaces = config('surfaces'), { timber } = config('joinery');
const { building } = control.rooms.find(room => room.building.kind === 'tavern');
const room = tavernLayout(building, settings, 'open');
const piece = type => room.pieces.find(p => p.type === type);
const table = piece('table'), bench = piece('bench');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

function mesh(p, { maxVertices, seed = 103, boards = false, recipe = timber } = {}) {
  const b = new InteriorBuilder({ maxVertices });
  b.enter(boards ? { x: -8, z: -13, yaw: 0.53 } : { x: 0, z: 0, yaw: 0 });
  if (boards) joinedBoards(b, p, recipe.table.height, seeded(seed), recipe.table, recipe);
  else drawTrestle(b, p, 0, recipe, seed);
  return b.arrays();
}

function triangles(groups) {
  const result = [];
  for (const { indices, positions, normals, uvs } of groups) {
    assert.equal(indices.length % 3, 0);
    assert.ok(uvs.every(Number.isFinite));
    for (let i = 0; i < indices.length; i += 3) {
      const points = [], sum = new Vector3();
      for (const index of indices.subarray(i, i + 3)) {
        assert.ok(index < positions.length / 3);
        const normal = new Vector3().fromArray(normals, index * 3);
        close(normal.length(), 1);
        sum.add(normal);
        points.push(new Vector3().fromArray(positions, index * 3));
      }
      const [a, b, c] = points;
      assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).dot(sum) > 0, 'outward winding');
      result.push(points);
    }
  }
  return result;
}

test('rotated planks close at the end cuts and preserve winding across small batches', () => {
  const groups = mesh(table, { boards: true });
  const faces = triangles(groups), edges = new Map();
  for (const face of faces) for (const [i, point] of face.entries()) {
    const key = [point.toArray().join(), face[(i + 1) % 3].toArray().join()].sort().join('|');
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  const seams = (timber.table.widths.length - 1) * timber.table.spans;
  assert.equal([...edges.values()].filter(count => count === 4).length, seams);
  for (const count of edges.values()) assert.ok(count === 2 || count === 4);
  for (const maxVertices of [4, 17, 48]) {
    const split = mesh(table, { boards: true, maxVertices });
    assert.ok(split.every(b => b.positions.length <= maxVertices * 3));
    assert.deepEqual(triangles(split), faces);
  }
  assert.deepEqual(mesh(table, { boards: true }), groups);
  const [other] = mesh(table, { boards: true, seed: 104 });
  assert.notDeepEqual(other.positions, groups[0].positions);
  assert.notDeepEqual(other.uvs, groups[0].uvs);
});

function hits(faces, origin, dir) {
  const ray = new Ray(new Vector3(...origin), new Vector3(...dir));
  return faces.flatMap(face => ray.intersectTriangle(...face, true, new Vector3()) ?? []);
}

test('both trestles stay inside the original outlines and the props rest on flat tops', () => {
  for (const p of [table, bench]) {
    const faces = triangles(mesh(p));
    const height = p === table ? 0.78 : 0.46;
    const half = (p.width ?? p.length) / 2;
    const depth = p.depth ?? 0.32;
    for (const point of faces.flat()) {
      assert.ok(Math.abs(point.x - p.x) <= half + 1e-6);
      assert.ok(Math.abs(-point.z - p.z) <= depth / 2 + 1e-6);
      assert.ok(point.y <= height + 1e-6 && point.y >= -timber.footSink - 1e-6);
    }
    const items = p === table ? [piece('candle'), piece('tableware'), settings.metal] : [p];
    for (const item of items) {
      const points = hits(faces, [item.x, 1, -item.z], [0, -1, 0]);
      close(Math.max(...points.map(point => point.y)), item.y ?? height);
    }
    const spec = timber[p.type];
    const y = spec.tie[2] + spec.tie[1] / 2;
    for (const sign of [-1, 1]) {
      const x = p.x + sign * (half - spec.supportInset);
      const points = hits(faces, [x, y, -p.z + 1], [0, 0, -1]);
      for (const width of [spec.post[1], spec.tie[0]]) {
        assert.ok(points.some(point => Math.abs(point.z + p.z - width / 2) < 1e-6));
      }
    }
  }
});

test('the underside closes behind each seam at normal incidence', () => {
  const faces = triangles(mesh(table));
  let seam = table.z - table.depth / 2;
  for (const fraction of timber.table.widths.slice(0, -1)) {
    seam += table.depth * fraction;
    for (const dx of [-0.5, 0, 0.5]) for (const offset of [-0.0001, 0.0001]) {
      const points = hits(faces, [table.x + dx, 1, -seam + offset], [0, -1, 0]);
      const y = Math.max(...points.map(point => point.y));
      assert.ok(y > timber.table.height - timber.table.thickness && y < timber.table.height - timber.table.bevel);
    }
  }
});

test('rejects oversize supports, floating ties and inverted boards', () => {
  for (const change of [{ cap: [1, 0.5, 0.1] }, { tie: [0.09, 0.11, 0.71] }, { widths: [0.5, 0.5, 0.01] }, { spans: 0 }]) {
    const recipe = { ...timber, table: { ...timber.table, ...change } };
    assert.throws(() => mesh(table, { recipe }), /Trestle exceeds|Invalid joined/);
  }
});

test('only the existing timber batch grows and the review keeps its original solids', () => {
  const before = tavernBatches(room, null, surfaces);
  const after = tavernBatches(room, null, { ...surfaces, timber });
  assert.deepEqual(after.map(b => b.materialKey), before.map(b => b.materialKey));
  for (const [i, group] of after.entries()) {
    if (group.materialKey !== 'wood') assert.deepEqual(group, before[i]);
    else {
      const delta = (group.indices.length - before[i].indices.length) / 3;
      assert.ok(delta > 0 && delta <= 450);
    }
  }
  assert.deepEqual(room.solids, tavernLayout(building, settings, 'open').solids);
});
