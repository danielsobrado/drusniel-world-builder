import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiscBillboardGeometry, usesDiscBillboard } from '../src/editor/stylized/ambient/DiscBillboardGeometry.js';

function fixture() {
  const allocated = [];
  class BufferGeometry {
    constructor() { this.attributes = {}; allocated.push(this); }
    setAttribute(name, value) { this.attributes[name] = value; }
    setIndex(value) { this.index = value; }
    dispose() { this.disposed = true; }
  }
  class Float32BufferAttribute {
    constructor(values, itemSize) { this.array = new Float32Array(values); this.itemSize = itemSize; }
  }
  return { three: { BufferGeometry, Float32BufferAttribute }, allocated };
}

test('only proven disc masks opt in; textured puffs and non-disc shapes stay square', () => {
  for (const shape of ['soft', 'glint', 'firefly', 'fluff']) {
    assert.equal(usesDiscBillboard(shape), false);
    assert.equal(usesDiscBillboard(shape, true), true);
  }
  for (const shape of ['puff', 'streak', 'shaft', 'unknown', undefined]) {
    assert.equal(usesDiscBillboard(shape, true), false);
  }
});

test('Float32 polygon conservatively contains the entire visible disc', () => {
  const geometry = createDiscBillboardGeometry(fixture().three);
  const p = geometry.attributes.position.array;
  for (let i = 0; i < 8; i++) {
    const a = i * 3, b = ((i + 1) % 8) * 3;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1];
    const distance = (dx * -p[a + 1] + dy * p[a]) / Math.hypot(dx, dy);
    assert.ok(distance >= 0.5, 'edge must not cross the visible disc');
  }
});

test('UVs preserve the original plane mapping and triangles retain winding and area', () => {
  const geometry = createDiscBillboardGeometry(fixture().three);
  const p = geometry.attributes.position.array, uv = geometry.attributes.uv.array;
  const n = geometry.attributes.normal.array;
  assert.equal(p.length, 24);
  assert.equal(geometry.index.length, 18);
  for (let i = 0; i < 8; i++) {
    assert.ok(Math.abs(uv[i * 2] - p[i * 3] - 0.5) < 1e-7);
    assert.ok(Math.abs(uv[i * 2 + 1] - p[i * 3 + 1] - 0.5) < 1e-7);
    assert.deepEqual(Array.from(n.slice(i * 3, i * 3 + 3)), [0, 0, 1]);
  }
  let area = 0;
  for (let i = 0; i < geometry.index.length; i += 3) {
    const [a, b, c] = geometry.index.slice(i, i + 3).map(v => v * 3);
    const cross = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
    assert.ok(cross > 0);
    area += cross / 2;
  }
  assert.ok(Math.abs(area - 0.8318) < 1e-7);
});

test('geometry is disposed if attribute creation fails', () => {
  const { three, allocated } = fixture();
  three.BufferGeometry.prototype.setAttribute = () => { throw new Error('allocation failed'); };
  assert.throws(() => createDiscBillboardGeometry(three), /allocation failed/);
  assert.equal(allocated[0].disposed, true);
});
