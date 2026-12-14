import assert from 'node:assert/strict';
import test from 'node:test';
import { DataTexture, FloatType, RedFormat, RGBAFormat, SRGBColorSpace, LinearFilter } from 'three/webgpu';
import { TerrainArrayTexture } from '../src/editor/materials/TerrainArrayTexture.js';

function rendererFixture() {
  const allocations = new Map(), writes = [];
  const renderer = {
    backend: { isWebGPUBackend: true, device: { limits: { maxTextureArrayLayers: 64 } } },
    _textures: allocations,
    initTexture(texture) {
      writes.push(texture.layerUpdates.size ? [...texture.layerUpdates] : null);
      texture.clearLayerUpdates();
      allocations.set(texture, { version: texture.version });
    },
  };
  return { renderer, allocations, writes };
}

test('terrain array preserves float height precision and texture metadata', () => {
  const template = new DataTexture(new Float32Array(9), 3, 3, RedFormat, FloatType);
  template.userData.surfaceMaskPad = 1;
  const array = new TerrainArrayTexture(template, 3);
  try {
    assert.equal(array.texture.format, RedFormat);
    assert.equal(array.texture.type, FloatType);
    assert.equal(array.texture.image.depth, 3);
    assert.equal(array.texture.userData.surfaceMaskPad, 1);
    array.writeLayer(2, new Float32Array(9).fill(-1234.125));
    assert.deepEqual(array.data.slice(18), new Float32Array(9).fill(-1234.125));
    assert.deepEqual(array.data.slice(0, 18), new Float32Array(18));
    assert.throws(() => array.writeLayer(3, new Float32Array(9)), /layer/);
    assert.throws(() => array.writeLayer(0, new Uint8Array(9)), /layout/);
  } finally { array.dispose(); template.dispose(); }
});

test('terrain array requires full initialization then publishes only budgeted dirty layers', () => {
  const template = new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat);
  template.colorSpace = SRGBColorSpace;
  template.minFilter = template.magFilter = LinearFilter;
  const array = new TerrainArrayTexture(template, 4);
  const { renderer, writes } = rendererFixture();
  try {
    assert.equal(array.texture.colorSpace, SRGBColorSpace);
    assert.equal(array.texture.minFilter, LinearFilter);
    array.writeLayer(1, new Uint8Array(16).fill(10));
    assert.deepEqual(array.flush(renderer, 63), { ready: false, bytes: 0, layers: 0 });
    assert.deepEqual(array.flush(renderer, 64), { ready: true, bytes: 64, layers: 4 });
    assert.deepEqual(writes, [null]);
    array.writeLayer(3, new Uint8Array(16).fill(20));
    array.writeLayer(1, new Uint8Array(16).fill(30));
    array.writeLayer(3, new Uint8Array(16).fill(40));
    assert.deepEqual(array.flush(renderer, 16), { ready: false, bytes: 16, layers: 1 });
    assert.deepEqual(writes, [null, [3]]);
    assert.deepEqual(array.flush(renderer, 16), { ready: true, bytes: 16, layers: 1 });
    assert.deepEqual(writes, [null, [3], [1]]);
    assert.deepEqual(array.flush(renderer, 0), { ready: true, bytes: 0, layers: 0 });
    assert.deepEqual(array.data.slice(48), new Uint8Array(16).fill(40));
  } finally { array.dispose(); template.dispose(); }
});

test('eviction requires a complete upload and a replacement device requires a new array owner', () => {
  const template = new DataTexture(new Uint8Array(16), 2, 2);
  const array = new TerrainArrayTexture(template, 3);
  const { renderer, allocations, writes } = rendererFixture();
  try {
    array.flush(renderer);
    allocations.delete(array.texture);
    array.writeLayer(1, new Uint8Array(16).fill(5));
    assert.equal(array.flush(renderer, 16).ready, false);
    assert.equal(array.flush(renderer, 48).bytes, 48);
    renderer.backend.device = { limits: { maxTextureArrayLayers: 64 } };
    assert.throws(() => array.flush(renderer, 48), /replacement/);
    assert.deepEqual(writes, [null, null]);
    assert.throws(() => array.flush(rendererFixture().renderer), /replacement/);
    array.dispose();
    assert.throws(() => array.flush(renderer), /disposed/);
  } finally { array.dispose(); template.dispose(); }
});

test('failed array uploads retain dirty data and require a complete retry', () => {
  const template = new DataTexture(new Uint8Array(16), 2, 2);
  const array = new TerrainArrayTexture(template, 3);
  const { renderer, writes } = rendererFixture();
  try {
    array.flush(renderer);
    array.writeLayer(1, new Uint8Array(16).fill(7));
    const upload = renderer.initTexture;
    renderer.initTexture = () => { throw new Error('device failure'); };
    assert.throws(() => array.flush(renderer, 16), /device failure/);
    assert.equal(array.dirty.has(1), true);
    assert.equal(array.texture.layerUpdates.size, 0);
    renderer.initTexture = upload;
    assert.equal(array.flush(renderer, 16).ready, false);
    assert.equal(array.flush(renderer, 48).ready, true);
    assert.deepEqual(writes, [null, null]);
  } finally { array.dispose(); template.dispose(); }
});

test('a placeholder array is not accepted as a completed GPU upload', () => {
  const template = new DataTexture(new Uint8Array(16), 2, 2);
  const array = new TerrainArrayTexture(template, 2);
  const { renderer, allocations } = rendererFixture();
  try {
    array.writeLayer(0, new Uint8Array(16).fill(5));
    const upload = renderer.initTexture;
    renderer.initTexture = texture => {
      upload.call(renderer, texture);
      allocations.get(texture).isDefaultTexture = true;
    };
    assert.throws(() => array.flush(renderer), /not consumed/);
    assert.equal(array.initialized, false);
    assert.equal(array.dirty.has(0), true);
    renderer.initTexture = upload;
    assert.equal(array.flush(renderer).ready, true);
  } finally { array.dispose(); template.dispose(); }
});
