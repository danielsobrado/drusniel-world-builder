import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomTracer } from '../src/editor/world/settlements/view/interior/RoomTracer.js';
import { packShadowTree, TREE_SIDE } from '../src/editor/world/settlements/view/interior/RoomShadowTreeBake.js';

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = ([a, b, c], [x, y, z]) => [b*z-c*y, c*x-a*z, a*y-b*x];

// Independent plane intersection and edge tests for the GPU stream.
function trace(stream, origin, ray) {
  let depth = Infinity;
  for (let at = 0; at < stream.length;) {
    const a = [...stream.slice(at, at + 3)], b = [...stream.slice(at + 4, at + 7)];
    if (stream[at + 3]) {
      const l = sub(a, origin).map((x, i) => x / ray[i]);
      const h = sub(b, origin).map((x, i) => x / ray[i]);
      const enter = Math.max(0, ...l.map((v, i) => Math.min(v, h[i])));
      const exit = Math.min(depth, ...l.map((v, i) => Math.max(v, h[i])));
      const skip = stream[at + 3] * 4;
      assert.ok(skip > at && skip <= stream.length);
      at = enter <= exit ? at + 8 : skip;
      continue;
    }
    const c = [...stream.slice(at + 8, at + 11)];
    const n = cross(b, c);
    const t = dot(n, sub(a, origin)) / dot(n, ray);
    if (t > 0.0001 && t < depth) {
      const p = sub(origin.map((x, i) => x + t * ray[i]), a);
      const u = dot(cross(p, c), n) / dot(n, n);
      const v = dot(cross(b, p), n) / dot(n, n);
      if (u >= 0 && v >= 0 && u + v <= 1) depth = t;
    }
    at += 12;
  }
  return depth;
}

test('floor-relative furniture traversal preserves gaps and excludes the room shell', () => {
  const vertices = [];
  function panel(x, end, z) {
    vertices.push(x, 11, z, end, 11, z, x, 13, z, end, 11, z, end, 13, z, x, 13, z);
  }
  panel(-10, 10, 0.25);
  for (let i = -5; i < 5; i++) panel(i, i + 0.45, 1 + Math.abs(i) / 8);
  const indices = Array.from({ length: vertices.length / 3 }, (_, i) => i);
  const full = new RoomTracer(vertices, indices);
  const props = new RoomTracer(vertices, indices.slice(6));
  const stream = packShadowTree(full, 2, 11);
  assert.equal(stream[3] * 4, stream.length);
  let hits = 0;
  for (let i = 0; i < 400; i++) {
    const ray = [(i - 200.25) / 70, 0.037, 1];
    const t = trace(stream, [0, 1, 0], ray);
    if (props.cast(0, 12, 0, ...ray)) {
      assert.ok(Math.abs(t - props.distance) < 1e-5);
      hits++;
    } else assert.equal(t, Infinity);
  }
  assert.ok(hits > 0 && hits < 400);
  assert.equal(packShadowTree(full, indices.length / 3, 11), null);
});

test('oversized meshes decline the optional GPU stream before allocation', () => {
  const order = { length: TREE_SIDE * TREE_SIDE };
  assert.equal(packShadowTree({ order }, 0, 0), null);
});
