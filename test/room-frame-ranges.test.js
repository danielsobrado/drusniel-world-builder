import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { InteriorBatchStore } from '../src/editor/world/settlements/view/interior/InteriorBatchStore.js';
import { excludeRoom, InteriorRoomIndex } from '../src/editor/world/settlements/view/interior/InteriorRoomIndex.js';

function mesh(values) {
  return { geometry: new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(values), 1)) };
}

test('removing any contiguous room preserves all other triangles and winding, then restores original order', () => {
  const values = Array.from({ length: 60 }, (_, i) => 66000 + i);
  const triangles = indices => Array.from({ length: indices.length / 3 }, (_, i) => indices.slice(i * 3, i * 3 + 3)).sort();
  for (let start = 0; start < values.length; start += 3) {
    for (let count = 3; count <= values.length - start; count += 3) {
      const m = mesh(values);
      const { index, drawRange } = m.geometry;
      const patch = excludeRoom([m], [{ slot: 0, start, count }]);
      const rest = values.slice();
      rest.splice(start, count);
      assert.deepEqual(triangles([...index.array.slice(0, drawRange.count)]), triangles(rest));
      assert.equal(patch.bytes, Math.min(count, rest.length - start) * 4);
      patch.restore();
      patch.restore();
      assert.equal(drawRange.count, Infinity);
      assert.deepEqual([...index.array], values);
      assert.equal(index.updateRanges.length, patch.bytes ? 1 : 0);
    }
  }
});

test('a malformed last range cannot partially hide the first material', () => {
  const m = mesh([0, 1, 2, 3, 4, 5]);
  assert.throws(() => excludeRoom([m, m], [{ slot: 0, start: 0, count: 3 }, { slot: 1, start: 3, count: 6 }]));
  assert.equal(m.geometry.index.version, 0);
  assert.equal(m.geometry.drawRange.count, Infinity);
});

test('recording handles split pages, negative cells and revisits without absorbing exterior geometry', () => {
  const store = new InteriorBatchStore({ maxVertices: 6 });
  const index = new InteriorRoomIndex();
  for (const [x, n] of [[-1, 1], [1, 1], [-1, 4], [-1, 1]]) {
    store.enter(x, 0);
    for (let i = 0; i < n; i++) store.acquire('wood', 3).indices.push(0, 1, 2);
    store.acquire('exteriorWood', 3).indices.push(0, 1, 2);
    index.record(store, { x, yaw: 0 }, {});
  }
  assert.deepEqual(index.rooms.map(r => r.ranges.map(({ slot, start, count }) => [slot, start, count])),
    [[[0, 0, 3]], [[2, 0, 3]], [[0, 3, 3], [4, 0, 6], [5, 0, 3]], [[5, 3, 3]]]);
});
