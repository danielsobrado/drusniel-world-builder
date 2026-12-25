globalThis.GPUBufferUsage ??= { COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32 };

/** A renderer whose graphics card is plain memory: what WebGPU buffers, copies and three's attribute manager do, and no more. */
export function fakeVertexGpu() {
  const data = new Map(), managed = new Set(), buffers = new Set();
  const device = {
    createBuffer({ size }) {
      const buffer = { size, bytes: new Uint8Array(size), destroy() { buffers.delete(buffer); buffer.bytes = null; } };
      buffers.add(buffer);
      return buffer;
    },
    createCommandEncoder() {
      const copies = [];
      return {
        copyBufferToBuffer: (...copy) => copies.push(copy),
        finish: () => () => {
          for (const [from, start, into, at, size] of copies) into.bytes.set(from.bytes.subarray(start, start + size), at);
        },
      };
    },
    queue: {
      writeBuffer(buffer, offset, array) {
        buffer.bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offset);
      },
      submit: commands => { for (const run of commands) run(); },
    },
  };
  const backend = {
    isWebGPUBackend: true, device,
    get(attribute) {
      if (!data.has(attribute)) data.set(attribute, {});
      return data.get(attribute);
    },
  };
  const info = { memoryMap: new WeakMap(), memory: { total: 0, attributesSize: 0, indexAttributesSize: 0 } };
  const renderer = {
    backend, info, hasFeature: name => name === 'indirect-first-instance',
    _attributes: {
      has: attribute => managed.has(attribute),
      update(attribute) {
        managed.add(attribute);
        const size = attribute.array.byteLength;
        info.memoryMap.set(attribute, { size });
        info.memory.total += size;
        if (backend.get(attribute).buffer) return;
        const buffer = device.createBuffer({ size });
        device.queue.writeBuffer(buffer, 0, attribute.array);
        backend.get(attribute).buffer = buffer;
      },
      delete(attribute) {
        if (!managed.delete(attribute)) return;
        info.memory.total -= info.memoryMap.get(attribute).size;
        backend.get(attribute).buffer.destroy();
        data.delete(attribute);
      },
    },
  };
  return {
    renderer,
    /** Bytes of every buffer not yet destroyed. */
    residentBytes: () => [...buffers].reduce((sum, { size }) => sum + size, 0),
    /** What the card holds for an attribute, as its own type. */
    read(attribute) {
      const { bytes } = backend.get(attribute).buffer;
      return new attribute.array.constructor(bytes.buffer, bytes.byteOffset, bytes.byteLength / attribute.array.BYTES_PER_ELEMENT);
    },
  };
}
