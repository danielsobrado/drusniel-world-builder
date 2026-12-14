import { InstanceStagingBuffer } from '../../stylized/lod/InstanceStagingBuffer.js';

const CAPACITY_BYTES = 256;
const PUBLICATIONS = [
  { offset: 0, words: 16, seed: 0x12345678 },
  { offset: 80, words: 8, seed: 0x87654321 },
  { offset: 128, words: 32, seed: 0xa5a5a5a5 },
];

/** Explicit native QA; no readback or queue wait is added to the gameplay path. */
export async function instanceStagingNativeProbe(renderer) {
  const device = renderer?.backend?.device;
  if (!renderer?.backend?.isWebGPUBackend || !device) throw new Error('Native WebGPU is required.');
  if (device.adapterInfo?.isFallbackAdapter) throw new Error('A fallback adapter cannot accept instance staging.');
  const queue = device.queue;
  const usage = globalThis.GPUBufferUsage;
  const pool = new InstanceStagingBuffer(CAPACITY_BYTES);
  const expected = new Uint32Array(CAPACITY_BYTES / Uint32Array.BYTES_PER_ELEMENT);
  let destination = null, readback = null;
  let previous = null;
  const capacities = [], reused = [];
  device.pushErrorScope('validation');
  try {
    destination = device.createBuffer({ label: 'Instance staging QA destination', size: CAPACITY_BYTES,
      usage: usage.COPY_SRC | usage.COPY_DST });
    readback = device.createBuffer({ label: 'Instance staging QA readback', size: CAPACITY_BYTES,
      usage: usage.COPY_DST | usage.MAP_READ });
    for (const { offset, words, seed } of PUBLICATIONS) {
      const values = Uint32Array.from({ length: words }, (_, index) => (seed ^ (index * 0x10203)) >>> 0);
      const scratch = pool.acquire(device, values.byteLength);
      reused.push(previous === scratch);
      capacities.push(scratch.size);
      previous = scratch;
      expected.set(values, offset / Uint32Array.BYTES_PER_ELEMENT);
      queue.writeBuffer(scratch, 0, values);
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(scratch, 0, destination, offset, values.byteLength);
      queue.submit([encoder.finish()]);
    }
    // Both reuse and growth occur before any queue drain; retire the last buffer too.
    pool.clear();
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(destination, 0, readback, 0, CAPACITY_BYTES);
    queue.submit([encoder.finish()]);
    await readback.mapAsync(globalThis.GPUMapMode.READ);
    if (renderer.backend.device !== device || device.queue !== queue) throw new Error('WebGPU device changed during staging probe.');
    const actual = new Uint32Array(readback.getMappedRange());
    for (let i = 0; i < expected.length; i++) {
      if (actual[i] !== expected[i]) throw new Error(`Instance staging readback mismatch at word ${i}.`);
    }
    readback.unmap();
    if (reused[0] || !reused[1] || reused[2] || capacities[0] !== 64
        || capacities[1] !== 64 || capacities[2] !== 128) {
      throw new Error('Unexpected instance staging allocation or reuse.');
    }
    return { publications: PUBLICATIONS.length, capacities, reused, readbackBytes: CAPACITY_BYTES, readbackMatched: true };
  } finally {
    try {
      pool.clear();
      readback?.destroy();
      destination?.destroy();
    } finally {
      const error = await device.popErrorScope();
      if (error) throw new Error(`Instance staging validation failed: ${error.message}`);
    }
  }
}
