import assert from 'node:assert/strict';
import test from 'node:test';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { drawPiece } from '../src/editor/world/settlements/view/interior/RoomFurnitureMesh.js';
import { shelfLevels } from '../src/editor/world/settlements/view/interior/RoomProps.js';

/** A unit cube from y 0 to 1, centred on x and z, as the pack stores a prop. */
function cube() {
  const positions = [], normals = [], uvs = [], indices = [];
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const base = positions.length / 3;
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0];
      p[axis] = sign * 0.5; p[u] = a * 0.5; p[v] = b * 0.5;
      positions.push(p[0], p[1] + 0.5, p[2]);
      const n = [0, 0, 0]; n[axis] = sign;
      normals.push(...n);
      uvs.push((a + 1) / 2, (b + 1) / 2);
    }
    // Counter-clockwise seen from outside, as glTF winds a face.
    if (sign > 0) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices), size: [1, 1, 1], shelves: [] };
}

function room() {
  const builder = new InteriorBuilder();
  builder.enter({ x: 10, z: 20, yaw: 0 }, [{ at: [0, 1, 0], color: [1, 0.5, 0.2], strength: 1, radius: 1 }]);
  return builder;
}

const batches = (builder) => {
  const all = builder.arrays();
  return (key) => all.find(({ materialKey }) => materialKey === key);
};

test('a scan stands in for a piece, scaled to it and lit like the room', () => {
  const builder = room();
  drawPiece(builder, { type: 'bucket', x: 1, z: 2 }, 0, 2.6, { props: new Map([['bucket-01', cube()]]) });
  const batch = batches(builder);
  const props = batch('props');
  assert.equal(props.positions.length / 3, 24);
  assert.equal(props.indices.length, 36);
  const xs = [], ys = [], zs = [];
  for (let index = 0; index < props.positions.length; index += 3) {
    xs.push(props.positions[index]); ys.push(props.positions[index + 1]); zs.push(props.positions[index + 2]);
  }
  // Settlement-local: x plan x, z minus plan z; the cube fitted to 0.42 high.
  assert.ok(Math.abs((Math.min(...ys)) - 0) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 0.42) < 1e-4);
  const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  assert.ok(Math.abs(centre[0] - 11) < 1e-4 && Math.abs(centre[1] + 22) < 1e-4);
  assert.ok(props.fire.some((value) => value > 0), 'the room light reaches the prop');
  assert.equal(batch('wood'), undefined, 'no procedural bucket drawn as well');
});

test('without the pack, or without that scan, the procedural piece is drawn', () => {
  for (const props of [null, { props: new Map() }]) {
    const builder = room();
    drawPiece(builder, { type: 'bucket', x: 1, z: 2 }, 0, 2.6, props);
    const batch = batches(builder);
    assert.equal(batch('props'), undefined);
    assert.ok(batch('wood').positions.length > 0);
  }
});

test('a scan keeps its handedness and faces outward once stored', () => {
  const builder = room();
  drawPiece(builder, { type: 'crate', x: 0, z: 0 }, 0, 2.6, { props: new Map([['crate-01', cube()], ['crate-02', cube()]]) });
  const { positions, normals, indices } = batches(builder)('props');
  // Every triangle's winding agrees with its stored normal.
  for (let index = 0; index < indices.length; index += 3) {
    const [a, b, c] = [indices[index] * 3, indices[index + 1] * 3, indices[index + 2] * 3];
    const u = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
    const v = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    assert.ok(cross[0] * normals[a] + cross[1] * normals[a + 1] + cross[2] * normals[a + 2] > 0);
  }
});

test('shelf levels are where upward faces cover a good share of the prop', () => {
  const { positions, normals, indices } = cube();
  // Only the top faces up, and the top is not a shelf.
  assert.deepEqual(shelfLevels(positions, normals, indices, 1), []);
  const shelf = { positions: new Float32Array([0, 0.6, 0, 1, 0.6, 0, 1, 0.6, -1]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), indices: [0, 1, 2] };
  const [level] = shelfLevels(shelf.positions, shelf.normals, shelf.indices, 2);
  assert.ok(Math.abs(level - 0.6) < 0.02);
});
