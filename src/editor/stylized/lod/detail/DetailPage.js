import { AttributeType } from 'three/src/renderers/common/Constants.js';

const WIDTH = 64;
const WORD = Uint32Array.BYTES_PER_ELEMENT;
const COMMAND = 5;
const HEADER = 12;

function streams(mesh) {
  return [mesh.instanceMatrix, ...Object.values(mesh.geometry.attributes).filter(a => a.isInstancedBufferAttribute)];
}

export function layoutFor(owner, prototype, rows, parts) {
  if (!rows.length || !parts?.length) return null;
  const errors = owner.levels.errorsOf(owner.view.prototypes[prototype]);
  if (!errors.length || errors.length > 4 || !errors.every(Number.isFinite)) return null;
  const attributes = new Set();
  for (const mesh of parts) {
    const g = mesh.geometry;
    if (!g.index || mesh.material.transparent || mesh.castShadow || (g.userData.detailLevels?.length ?? 1) !== errors.length
        || !mesh.instanceMatrix.isStorageInstancedBufferAttribute) return null;
    for (const a of streams(mesh)) {
      if (!(a.array instanceof Float32Array) || a.isInterleavedBufferAttribute || a.meshPerAttribute > 1) return null;
      attributes.add(a);
    }
  }
  const n = rows.length, blocks = Math.ceil(n / WIDTH);
  const bounds = HEADER + attributes.size * 2;
  const ranges = rows.some(row => row.detailRange > 0) ? bounds + n * 5 : 0;
  const args = Math.max(ranges ? ranges + n : bounds + n * 5, 3 * n + blocks * 4);
  let words = args + parts.length * errors.length * COMMAND;
  for (const a of attributes) words += n * a.itemSize;
  return { n, blocks, errors, bounds, args, words, ranges };
}

function sameWords(packed, start, data) {
  for (let i = 0; i < data.length; i++) {
    if (packed[start + i] !== data[i]) return false;
  }
  return true;
}

export class DetailPage {
  constructor(device, layout, viewBuffer, owner, prototype, rows, parts, spec) {
    const { n, blocks, errors, bounds, args, words } = spec;
    this.blocks = blocks;
    this.targets = [];
    const packed = new Uint32Array(words);
    const floats = new Float32Array(packed.buffer);
    const attributes = new Set(parts.flatMap(streams));
    packed.set([n, errors.length, blocks, attributes.size, bounds, parts.length, args]);
    packed[7] = spec.ranges ?? 0;
    floats.set(errors, 8);
    const anchor = owner.view.instanceAnchor;
    for (let i = 0; i < n; i++) {
      const { center, radius } = owner.sphereFor(prototype, rows[i]);
      const start = bounds + i * 5;
      floats[start] = center.x - anchor.x;
      floats[start+1] = center.y;
      floats[start+2] = center.z - anchor.z;
      floats[start+3] = radius;
      floats[start+4] = rows[i].matrix.getMaxScaleOnAxis();
      if (spec.ranges) floats[spec.ranges + i] = rows[i].detailRange ?? 0;
    }
    let offset = args;
    for (const mesh of parts) {
      const { geometry } = mesh;
      if (mesh.count !== n || !geometry.indirect || geometry.indirect.array.length !== COMMAND * errors.length) {
        throw new Error('Incomplete detail draw range');
      }
      packed.set(geometry.indirect.array, offset);
      this.addTarget(geometry.indirect, AttributeType.INDIRECT, offset, geometry.indirect.array.length);
      geometry.indirectOffset = errors.map((_, i) => i * COMMAND * WORD);
      offset += geometry.indirect.array.length;
    }
    // Compare once on publication. Each mesh keeps its own destination and version.
    const fields = [];
    let field = HEADER;
    for (const a of attributes) {
      const length = n * a.itemSize;
      if (a.array.length < length) throw new Error('Incomplete detail stream');
      const data = new Uint32Array(a.array.buffer, a.array.byteOffset, length);
      const match = fields.find(item => item.length === length && sameWords(packed, item.start, data));
      const start = match?.start ?? offset;
      if (!match) {
        fields.push({ start, length });
        packed[field++] = start;
        packed[field++] = a.itemSize;
        packed.set(data, start);
        offset += length;
      }
      this.addTarget(a, a.isStorageInstancedBufferAttribute ? AttributeType.STORAGE : AttributeType.VERTEX, start, length);
    }
    packed[3] = fields.length;
    this.sourceBytes = offset * WORD;
    try {
      const flags = GPUBufferUsage;
      this.source = device.createBuffer({ size: this.sourceBytes, usage: flags.STORAGE | flags.COPY_DST });
      this.result = device.createBuffer({ size: this.sourceBytes, usage: flags.STORAGE | flags.COPY_SRC });
      device.queue.writeBuffer(this.source, 0, packed.subarray(0, offset));
      this.group = device.createBindGroup({ layout, entries: [viewBuffer, this.source, this.result]
        .map((buffer, binding) => ({ binding, resource: { buffer } })) });
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  addTarget(attribute, type, offset, length) {
    this.targets.push({ attribute, type, offset: offset * WORD, bytes: length * WORD, version: attribute.version });
  }

  current(renderer) {
    for (const target of this.targets) {
      if (target.attribute.version !== target.version || !renderer.backend.has(target.attribute)
          || renderer.backend.get(target.attribute).buffer !== target.buffer) return false;
    }
    return true;
  }

  copy(renderer, encoder) {
    for (const target of this.targets) {
      const { attribute, type, offset, bytes, version } = target;
      if (version !== attribute.version) throw new Error('Detail stream changed outside publication');
      renderer._attributes.update(attribute, type);
      const { buffer, _paddedItemSize } = renderer.backend.get(attribute);
      if (!buffer || !(buffer.usage & GPUBufferUsage.COPY_DST) || buffer.size < bytes || _paddedItemSize !== undefined) {
        throw new Error('Unsupported detail target');
      }
      target.buffer = buffer;
      encoder.copyBufferToBuffer(this.result, offset, buffer, 0, bytes);
    }
  }

  dispose() {
    this.source?.destroy();
    this.result?.destroy();
    for (const { attribute } of this.targets) {
      attribute.clearUpdateRanges();
      attribute.needsUpdate = true;
      attribute.addUpdateRange(0, attribute.array.length);
    }
  }
}
