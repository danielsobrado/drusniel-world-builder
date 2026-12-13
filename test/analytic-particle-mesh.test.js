import assert from 'node:assert/strict';
import test from 'node:test';
import { createAnalyticParticleMesh, particleDrawCount, setParticleDrawCount } from '../src/editor/stylized/ambient/AnalyticParticleMesh.js';

function fixture() {
  const planes = [], geometries = [];
  class PlaneGeometry {
    constructor() { planes.push(this); this.attributes = { position: [1, 2, 3], uv: [0, 1] }; this.index = [0, 1, 2]; }
    dispose() { this.disposed = true; }
  }
  class InstancedBufferGeometry {
    constructor() { geometries.push(this); this.isInstancedBufferGeometry = true; }
    copy(source) { this.attributes = structuredClone(source.attributes); this.index = source.index.slice(); return this; }
    dispose() { this.disposed = true; }
  }
  class Mesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
  class InstancedMesh extends Mesh {
    constructor(geometry, material, count) { super(geometry, material); this.count = count; this.instanceMatrix = { array: new Float32Array(count * 16) }; }
  }
  return { three: { PlaneGeometry, InstancedBufferGeometry, Mesh, InstancedMesh }, planes, geometries };
}

test('matrix-free path preserves the quad and material without a transform buffer', () => {
  const { three, planes } = fixture(), material = {};
  const mesh = createAnalyticParticleMesh(three, material, 6000, true);
  assert.equal(mesh.material, material);
  assert.equal(mesh.instanceMatrix, undefined);
  assert.deepEqual(mesh.geometry.attributes, planes[0].attributes);
  assert.deepEqual(mesh.geometry.index, planes[0].index);
  assert.equal(planes[0].disposed, true);
  assert.equal(particleDrawCount(mesh), 6000);
});

test('control keeps the ordinary instanced mesh and transform capacity', () => {
  const { three, planes } = fixture();
  const mesh = createAnalyticParticleMesh(three, {}, 6000);
  assert.equal(mesh.geometry, planes[0]);
  assert.equal(mesh.instanceMatrix.array.byteLength, 384000);
  assert.equal(particleDrawCount(mesh), 6000);
  assert.equal(planes[0].disposed, undefined);
});

test('both paths publish the same bounded draw prefix including zero and recovery', () => {
  for (const matrixFree of [false, true]) {
    const { three } = fixture();
    const mesh = createAnalyticParticleMesh(three, {}, 100, matrixFree);
    for (const [input, expected] of [[25.9, 25], [0, 0], [100, 100], [999, 100], [-1, 0], [NaN, 0]]) {
      assert.equal(setParticleDrawCount(mesh, input, 100), expected);
      assert.equal(particleDrawCount(mesh), expected);
    }
  }
});

test('invalid capacity fails before allocation and failed copying retires both geometries', () => {
  const { three, planes, geometries } = fixture();
  for (const n of [0, -1, 1.5, Infinity]) assert.throws(() => createAnalyticParticleMesh(three, {}, n), RangeError);
  assert.equal(planes.length, 0);
  three.InstancedBufferGeometry.prototype.copy = () => { throw new Error('copy failed'); };
  assert.throws(() => createAnalyticParticleMesh(three, {}, 1, true), /copy failed/);
  assert.equal(planes[0].disposed, true);
  assert.equal(geometries[0].disposed, true);
});
