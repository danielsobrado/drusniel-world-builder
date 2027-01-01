import assert from 'node:assert/strict';
import test from 'node:test';
import { DataArrayTexture, FloatType, RedFormat, RGBAFormat, UnsignedByteType } from 'three/webgpu';
import { isPinnedThree } from '../src/render/pinnedThree.js';
import WebGPUTextureUtils from 'three/src/renderers/webgpu/utils/WebGPUTextureUtils.js';

function uploadFixture({ width, height, layers, format, type, gpuFormat, ArrayType, channels }) {
  const elements = width * height * channels;
  const data = new ArrayType(elements * layers);
  for (let layer = 0; layer < layers; layer++) data.fill(layer + 1, layer * elements, (layer + 1) * elements);
  const texture = new DataArrayTexture(data, width, height, layers);
  texture.format = format;
  texture.type = type;
  const gpuTexture = {};
  const bytesPerLayer = elements * data.BYTES_PER_ELEMENT;
  const gpuBytes = new Uint8Array(bytesPerLayer * layers);
  const writes = [];
  const state = { texture: gpuTexture, textureDescriptorGPU: { format: gpuFormat } };
  const backend = {
    get: value => { assert.equal(value, texture); return state; },
    device: { queue: { writeTexture(destination, source, layout, extent) {
      assert.equal(destination.texture, gpuTexture);
      assert.equal(extent.width, width);
      assert.equal(extent.height, height);
      assert.equal(extent.depthOrArrayLayers, 1);
      const layer = destination.origin.z;
      assert.equal(layout.offset, layer * bytesPerLayer);
      assert.equal(layout.bytesPerRow, width * channels * data.BYTES_PER_ELEMENT);
      const bytes = new Uint8Array(source.buffer, source.byteOffset + layout.offset, bytesPerLayer);
      gpuBytes.set(bytes, layer * bytesPerLayer);
      writes.push({ layer, bytes: bytesPerLayer });
    } } },
  };
  const utils = new WebGPUTextureUtils(backend);
  const upload = () => {
    texture.needsUpdate = true;
    utils.updateTexture(texture, { image: texture.image });
  };
  return { texture, data, elements, gpuBytes, writes, bytesPerLayer, upload };
}

const cases = [
  { name: 'sRGB tile colors', width: 64, height: 64, gpuFormat: 'rgba8unorm-srgb', format: RGBAFormat, type: UnsignedByteType, ArrayType: Uint8Array, channels: 4 },
  { name: 'linear padded surface mask', width: 66, height: 66, gpuFormat: 'rgba8unorm', format: RGBAFormat, type: UnsignedByteType, ArrayType: Uint8Array, channels: 4 },
  { name: 'float height field', width: 65, height: 65, gpuFormat: 'r32float', format: RedFormat, type: FloatType, ArrayType: Float32Array, channels: 1 },
];

test('terrain array upload feasibility is pinned to the checked Three revision', () => {
  assert.ok(isPinnedThree);
});

for (const options of cases) {
  test(`Three WebGPU uploads only marked array layers: ${options.name}`, () => {
    const layers = 5;
    const f = uploadFixture({ ...options, layers });
    try {
      f.upload();
      assert.deepEqual(f.writes.map(write => write.layer), [0, 1, 2, 3, 4]);
      const old = f.gpuBytes.slice();
      f.writes.length = 0;
      const change = options.ArrayType === Float32Array ? -1234.125 : 127;
      f.data.fill(change, f.elements, 2 * f.elements);
      f.data.fill(change, 3 * f.elements, 4 * f.elements);
      f.texture.addLayerUpdate(3);
      f.texture.addLayerUpdate(1);
      f.texture.addLayerUpdate(3);
      f.upload();
      assert.deepEqual(f.writes, [{ layer: 3, bytes: f.bytesPerLayer }, { layer: 1, bytes: f.bytesPerLayer }]);
      assert.equal(f.texture.layerUpdates.size, 0);
      assert.deepEqual(f.gpuBytes, new Uint8Array(f.data.buffer));
      for (const layer of [0, 2, 4]) {
        const offset = layer * f.bytesPerLayer;
        assert.deepEqual(f.gpuBytes.subarray(offset, offset + f.bytesPerLayer), old.subarray(offset, offset + f.bytesPerLayer));
      }
      f.writes.length = 0;
      // No dirty marks means full upload, including a recreated allocation.
      f.upload();
      assert.equal(f.writes.length, layers);
    } finally { f.texture.dispose(); }
  });
}
