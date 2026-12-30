import assert from 'node:assert/strict';
import test from 'node:test';
import { packPart, tierSizes, uniqueRows } from '../scripts/lib/settlement-mesh-sizes.mjs';

/** A flat square as two loose triangles: six corners, four of them different. */
function square() {
  const corners = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
  const attribute = (itemSize, value) => ({ array: Float32Array.from(corners.flatMap(value)), itemSize });
  return { slot: 'stone', index: null, attributes: {
    position: attribute(3, ([x, y]) => [x * 4, y * 2, 0]), normal: attribute(3, () => [0, 0, 1]), uv: attribute(2, (corner) => corner),
    color: attribute(3, () => [0.5, 1.2, 0.25]), bakedAo: attribute(1, () => [0.5]),
  } };
}

test('rows are kept once, in the order they are met', () => {
  const { index, first } = uniqueRows(Uint32Array.from([1, 2, 3, 4, 1, 2, 5, 6]), 2);
  assert.deepEqual([...index], [0, 1, 0, 2]);
  assert.deepEqual([...first], [0, 1, 3]);
});

test('a mesh is weighed as it is, welded and packed', () => {
  const sizes = tierSizes([square()]);
  assert.deepEqual([sizes.triangles, sizes.vertices, sizes.weldedVertices], [2, 6, 4]);
  assert.equal(sizes.bytes, 6 * 48);
  assert.equal(sizes.weldedBytes, 4 * 48 + 6 * 2);
  assert.equal(sizes.packedBytes, 4 * 21 + 6 * 2);
});

test('packing keeps the corners of a part and refuses what it has no form for', () => {
  const [position] = packPart(square()), values = new Uint16Array(position.buffer);
  assert.deepEqual([...values], [0, 0, 0, 65535, 0, 0, 65535, 65535, 0, 0, 65535, 0]);
  const odd = square();
  odd.attributes.tangent = odd.attributes.normal;
  assert.throws(() => packPart(odd), /tangent/);
});
