import { AttributeType } from 'three/src/renderers/common/Constants.js';

const COUNTERS = Object.freeze({ [AttributeType.VERTEX]: 'attributes', [AttributeType.INDEX]: 'indexAttributes' });

const strideOf = attribute => attribute.itemSize * attribute.array.BYTES_PER_ELEMENT;

/**
 * Static vertex data that lives on the graphics card alone.
 *
 * three keeps the array behind every attribute for the attribute's whole life, although nothing reads a static
 * one again once it is uploaded. An attribute here holds an empty array of its type, its true `count`, and a
 * buffer this class allocates and fills: from arrays, or on the card from another attribute's buffer.
 *
 * Nothing can be read back, so whoever owns the data must be able to make it again. A lost device restarts the
 * whole editor (RendererRecovery), which does.
 */
export class GpuOnlyAttributes {
  constructor(renderer) { this.renderer = renderer; }

  get supported() {
    const { backend, _attributes: manager } = this.renderer ?? {};
    return Boolean(backend?.isWebGPUBackend && backend.device && manager?.update && manager?.delete);
  }

  /** Whether three uploads the attribute byte for byte: it widens or pads the others. */
  static storable(attribute) {
    return Boolean(attribute?.isBufferAttribute) && !attribute.isInterleavedBufferAttribute
      && !attribute.isStorageBufferAttribute && attribute.array.BYTES_PER_ELEMENT === 4;
  }

  bufferOf(attribute) { return this.renderer.backend.get(attribute).buffer ?? null; }

  /** Gives a geometry's attribute (or its `index`), whose array is empty, room for `count` items on the card, until the geometry is disposed. */
  allocate(geometry, name, count) {
    const type = name === 'index' ? AttributeType.INDEX : AttributeType.VERTEX;
    const attribute = name === 'index' ? geometry.index : geometry.attributes[name];
    const { backend, _attributes: manager, info } = this.renderer;
    const { VERTEX, INDEX, COPY_SRC, COPY_DST } = GPUBufferUsage;
    const size = count * strideOf(attribute);
    attribute.count = count;
    backend.get(attribute).buffer = backend.device.createBuffer({ label: attribute.name, size,
      usage: (type === AttributeType.INDEX ? INDEX : VERTEX) | COPY_SRC | COPY_DST });
    manager.update(attribute, type);
    // three frees the buffers of geometry it has drawn; this one may be dropped before that.
    geometry.addEventListener('dispose', () => this.release(attribute));
    // three measures a buffer by its array; this one's says nothing, and memory pressure reads the total.
    const tracked = info?.memoryMap?.get(attribute);
    if (!tracked) return;
    tracked.size = size;
    info.memory.total += size;
    info.memory[`${COUNTERS[type]}Size`] += size;
  }

  /**
   * Fills ranges of allocated attributes. Each `{ from, fromStart, into, intoStart, count }`, in items, is copied
   * on the card where `from` already has a buffer of the same type there, and written from its array where not.
   */
  fill(ranges) {
    const { device } = this.renderer.backend;
    let encoder = null;
    for (const { from, fromStart = 0, into, intoStart, count } of ranges) {
      if (count <= 0) continue;
      const stride = strideOf(into), target = this.bufferOf(into);
      const sameType = from.array.constructor === into.array.constructor;
      const source = sameType ? this.bufferOf(from) : null;
      if (source) {
        encoder ??= device.createCommandEncoder({ label: 'gpu-only-attributes' });
        encoder.copyBufferToBuffer(source, fromStart * stride, target, intoStart * stride, count * stride);
        continue;
      }
      const { itemSize } = into;
      const values = from.array.subarray(fromStart * itemSize, (fromStart + count) * itemSize);
      if (values.length !== count * itemSize) throw new Error('Vertex data is neither on the graphics card nor in memory.');
      device.queue.writeBuffer(target, intoStart * stride, sameType ? values : new into.array.constructor(values));
    }
    if (encoder) device.queue.submit([encoder.finish()]);
  }

  /** Drops an attribute's array and buffer. It keeps its count and its type, and can no longer be drawn. */
  release(attribute) {
    attribute.array = new attribute.array.constructor(0);
    if (this.renderer._attributes.has(attribute)) this.renderer._attributes.delete(attribute);
  }
}
