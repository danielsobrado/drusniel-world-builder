import { DataTexture, FloatType, RedFormat, RGBAFormat, SRGBColorSpace, NoColorSpace, UnsignedByteType } from 'three/webgpu';
import { TerrainArrayTexture } from '../../materials/TerrainArrayTexture.js';

const LAYERS = 5;
const ROW_ALIGNMENT = 256;
const CASES = [
  { name: 'tile', size: 64, channels: 4, ArrayType: Uint8Array, format: RGBAFormat, type: UnsignedByteType,
    colorSpace: SRGBColorSpace, gpuFormat: 'rgba8unorm-srgb' },
  { name: 'mask', size: 66, channels: 4, ArrayType: Uint8Array, format: RGBAFormat, type: UnsignedByteType,
    colorSpace: NoColorSpace, gpuFormat: 'rgba8unorm' },
  { name: 'height', size: 65, channels: 1, ArrayType: Float32Array, format: RedFormat, type: FloatType,
    colorSpace: NoColorSpace, gpuFormat: 'r32float' },
];

async function verifyReadback(device, gpuTexture, array, size, expected = new Uint8Array(array.data.buffer)) {
  const rowBytes = array.layerBytes / size;
  const stride = Math.ceil(rowBytes / ROW_ALIGNMENT) * ROW_ALIGNMENT;
  const buffer = device.createBuffer({ size: stride * size * LAYERS,
    usage: globalThis.GPUBufferUsage.COPY_DST | globalThis.GPUBufferUsage.MAP_READ });
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: gpuTexture }, { buffer, bytesPerRow: stride, rowsPerImage: size },
      { width: size, height: size, depthOrArrayLayers: LAYERS });
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(globalThis.GPUMapMode.READ);
    const actual = new Uint8Array(buffer.getMappedRange());
    for (let row = 0; row < size * LAYERS; row++) {
      for (let byte = 0; byte < rowBytes; byte++) {
        if (actual[row * stride + byte] !== expected[row * rowBytes + byte]) {
          throw new Error(`Terrain array readback mismatch at row ${row}, byte ${byte}.`);
        }
      }
    }
    buffer.unmap();
  } finally { buffer.destroy(); }
}

async function probeFormat(renderer, device, spec) {
  const template = new DataTexture(new spec.ArrayType(spec.size ** 2 * spec.channels), spec.size, spec.size, spec.format, spec.type);
  template.colorSpace = spec.colorSpace;
  const array = new TerrainArrayTexture(template, LAYERS);
  try {
    for (let layer = 0; layer < LAYERS; layer++) {
      array.writeLayer(layer, new spec.ArrayType(array.layerElements).fill(layer + 1));
    }
    const initial = array.flush(renderer);
    const gpuTexture = renderer.backend.get(array.texture).texture;
    if (gpuTexture?.format !== spec.gpuFormat) throw new Error(`Unexpected ${spec.name} GPU texture format: ${gpuTexture?.format}`);
    await verifyReadback(device, gpuTexture, array, spec.size);
    const expectedAfterFirst = new Uint8Array(array.data.buffer).slice();
    const value = spec.ArrayType === Float32Array ? -1234.125 : 127;
    array.writeLayer(3, new spec.ArrayType(array.layerElements).fill(value));
    array.writeLayer(1, new spec.ArrayType(array.layerElements).fill(value));
    const first = array.flush(renderer, array.layerBytes);
    const changed = new Uint8Array(array.data.buffer, 3 * array.layerBytes, array.layerBytes);
    expectedAfterFirst.set(changed, 3 * array.layerBytes);
    await verifyReadback(device, gpuTexture, array, spec.size, expectedAfterFirst);
    const second = array.flush(renderer, array.layerBytes);
    if (first.ready || !second.ready || first.layers !== 1 || second.layers !== 1) {
      throw new Error('Terrain dirty layer upload did not honor its budget.');
    }
    if (renderer.backend.get(array.texture).texture !== gpuTexture) throw new Error('Terrain array was reallocated during partial update.');
    await verifyReadback(device, gpuTexture, array, spec.size);
    return { name: spec.name, format: gpuTexture.format, initialBytes: initial.bytes,
      partialBytes: first.bytes + second.bytes, readbackMatched: true };
  } finally { array.dispose(); template.dispose(); }
}

/** Explicit standalone native QA only. Never call in a timed gameplay frame. */
export async function terrainArrayNativeProbe(renderer) {
  const device = renderer?.backend?.device;
  if (!renderer?.backend?.isWebGPUBackend || !device) throw new Error('Native WebGPU is required.');
  if (device.adapterInfo?.isFallbackAdapter) throw new Error('A fallback adapter cannot accept terrain arrays.');
  const results = [];
  for (const spec of CASES) {
    device.pushErrorScope('validation');
    try { results.push(await probeFormat(renderer, device, spec)); }
    finally {
      const error = await device.popErrorScope();
      if (error) throw new Error(`Terrain array validation failed: ${error.message}`);
    }
  }
  return { layers: LAYERS, results };
}
