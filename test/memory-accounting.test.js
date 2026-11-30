import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import Info from 'three/src/renderers/common/Info.js';
import { installCompressedTextureAccounting } from '../src/render/compressedTextureAccounting.js';

const mips = (...sizes) => sizes.map(size => ({ data: new Uint8Array(size), width: 4, height: 4 }));

test('compressed textures count their uploaded mips and are released in full', () => {
  const info = new Info();
  installCompressedTextureAccounting({ info });
  const flat = new THREE.CompressedTexture(mips(64, 16), 8, 8);
  const cube = new THREE.CompressedCubeTexture(Array.from({ length: 6 }, () => ({ width: 4, height: 4, mipmaps: mips(16) })));
  const data = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  for (const texture of [flat, cube, data]) info.createTexture(texture);
  assert.equal(info.memoryMap.get(flat), 80);
  assert.equal(info.memoryMap.get(cube), 96);
  assert.equal(info.memoryMap.get(data), 16);
  assert.equal(info.memory.total, 192);
  for (const texture of [flat, cube, data]) info.destroyTexture(texture);
  assert.equal(info.memory.total, 0);
});
