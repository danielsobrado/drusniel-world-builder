import assert from 'node:assert/strict';
import test from 'node:test';
import { houseParts } from '../src/labs/houseParts.js';
import { createLabMesh } from '../src/labs/labMesh.js';

function triangle(slot, relief, x = 0) {
  return {
    slot, relief, positions: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]), colors: null,
    indices: new Uint16Array([0, 1, 2]), occlusion: new Uint8Array([255, 0, 51]),
  };
}

test('mixed roof courses share one draw with correctly rebased indices, relief and cavity', () => {
  const raw = [triangle('roof', 'tiles'), { ...triangle('roof', null, 2), uvs: null }];
  const mesh = createLabMesh('far', houseParts({ parts: raw }));
  assert.equal(mesh.triangles, 2);
  assert.equal(mesh.parts.length, 1);
  assert.deepEqual(mesh.bounds.max, [3, 1, 0]);
  const [{ index, attributes }] = mesh.parts;
  assert.deepEqual([...index], [0, 1, 2, 3, 4, 5]);
  assert.deepEqual([...attributes.houseRelief.array], [1, 1, 1, 0, 0, 0]);
  assert.deepEqual([...attributes.uv.array.slice(6)], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(attributes.bakedAo.array, new Float32Array([1, 0, 0.2, 1, 0, 0.2]));
});

test('single parts reuse buffers and reject mismatched or untextured relief', () => {
  const log = triangle('wood', 'logs');
  const [wood, roof, stone] = houseParts({ parts: [
    log, { ...triangle('roof', 'tiles'), uvs: null }, triangle('stone', 'logs'),
  ] });
  assert.equal(wood.attributes.position.array, log.positions);
  assert.equal(wood.index, log.indices);
  assert.deepEqual([...wood.attributes.houseRelief.array], [1, 1, 1]);
  assert.equal(roof.attributes.houseRelief, undefined);
  assert.equal(stone.attributes.houseRelief, undefined);
});
