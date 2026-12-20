import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { mixedLeafTriangles, prototypeDigest } from '../../src/editor/stylized/forest/closeSource.js';

test('mixed donors reject wood, low coverage and flowers', () => {
  const part = { cut: 0.35, index: [0,1,2,2,3,0], attributes: {
    uv: { size: 2, values: [0,0,1,0,1,1,0,1] },
  } };
  const mask = rgba => mixedLeafTriangles(part, Uint8Array.from(rgba), 1, 1, false);
  assert.deepEqual(mask([30,150,60,255]), [0,1]);
  assert.deepEqual(mask([110,70,30,255]), []);
  assert.deepEqual(mask([30,150,60,10]), []);
  assert.deepEqual(mask([240,80,170,255]), []);
});

test('prototype signatures exclude placements and include attachment metadata and vertices', async () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([1,2,3], 3));
  const row = { key: 'tree|oak|0|1', tier: 'tree', family: 'oak', part: { geometry, material: { alphaTest: 0.5 } } };
  const original = await prototypeDigest(row);
  geometry.setAttribute('instanceDither', new Float32BufferAttribute([1,0,0], 3));
  assert.equal(await prototypeDigest(row), original);
  geometry.userData.closeTips = [[0,0,1]];
  const changed = await prototypeDigest(row);
  assert.notEqual(changed, original);
  geometry.attributes.position.setY(0, 3);
  assert.notEqual(await prototypeDigest(row), changed);
  geometry.dispose();
});
