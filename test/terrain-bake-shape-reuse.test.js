import assert from 'node:assert/strict';
import test from 'node:test';
import { reuseTerrainShapeTexel } from '../src/editor/materials/TerrainBakeShapeReuse.js';

const floatFields = ['heights', 'slopes', 'gradientsX', 'gradientsZ', 'curvatures'];
function fixture(chunkSize, resolution, enabled) {
  const count = resolution ** 2;
  const buffers = Object.fromEntries(floatFields.map(key => [key, new Float32Array(count)]));
  Object.assign(buffers, { sourceIndices: new Uint32Array(count), terrainShapePixels: new Uint16Array(count * 2), farNormal: new Int8Array(count * 2) });
  const cell = i => Math.floor(resolution > 1 ? i / (resolution - 1) * chunkSize : chunkSize / 2) + 2;
  let evaluations = 0;
  for (let z = 0; z < resolution; z++) for (let x = 0; x < resolution; x++) {
    const index = z * resolution + x;
    const sourceIndex = cell(z) * (chunkSize + 4) + cell(x);
    buffers.sourceIndices[index] = sourceIndex;
    if (enabled && reuseTerrainShapeTexel(index, x, resolution, sourceIndex, buffers)) continue;
    evaluations++;
    floatFields.forEach((key, k) => { buffers[key][index] = Math.sin(sourceIndex + k) * 81.123456789; });
    buffers.terrainShapePixels[index * 2] = (sourceIndex * 131) & 65535;
    buffers.terrainShapePixels[index * 2 + 1] = (sourceIndex * 317) & 65535;
    buffers.farNormal[index * 2] = sourceIndex % 127;
    buffers.farNormal[index * 2 + 1] = -(sourceIndex % 127);
  }
  return { buffers, evaluations };
}

test('all shape buffers match the control including packed channels', () => {
  for (const n of [1, 4, 17, 64]) for (const resolution of [1, 2, 4, 32, 64, 128]) {
    const control = fixture(n, resolution, false), candidate = fixture(n, resolution, true);
    assert.deepEqual(candidate.buffers, control.buffers);
    assert.ok(candidate.evaluations <= control.evaluations);
  }
});

test('high tier evaluates exactly 4225 cells instead of 16384 texels', () => {
  const result = fixture(64, 128, true);
  assert.equal(result.evaluations, 65 ** 2);
  assert.equal(128 ** 2 - result.evaluations, 12159);
});

test('balanced and low tiers have no redundant source-cell calculations', () => {
  for (const resolution of [32, 64]) assert.equal(fixture(64, resolution, true).evaluations, resolution ** 2);
});

test('first texel and a different cell never copy uninitialized data', () => {
  const { buffers } = fixture(4, 4, false);
  assert.equal(reuseTerrainShapeTexel(0, 0, 4, 0, buffers), false);
  assert.equal(reuseTerrainShapeTexel(4, 0, 4, buffers.sourceIndices[3], buffers), false);
});
