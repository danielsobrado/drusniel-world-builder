import { BufferGeometry, BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute } from 'three';
import { PACK_VERSION } from './closeFoliageSettings.js';

const hash = /^[0-9a-f]{64}$/;
export function readDetailIndex(manifest) {
  if (manifest.version !== PACK_VERSION || !Array.isArray(manifest.records) || !manifest.records.length
    || !hash.test(manifest.generator) || !hash.test(manifest.config)) throw new Error('Unsupported or empty close foliage index');
  const result = new Map();
  for (const row of manifest.records) {
    const id = row.key + ':' + row.variant;
    if (!['tree','shrub','ground'].includes(row.tier) || !row.key?.startsWith(row.tier + '|')
      || !Number.isSafeInteger(row.baseTriangles) || row.baseTriangles < 1
      || result.has(id) || ![0, 1].includes(row.variant) || !hash.test(row.hash)
      || !hash.test(row.sourceHash) || !hash.test(row.prototypeHash) || !Number.isSafeInteger(row.bytes) || row.bytes <= 0
      || !Number.isSafeInteger(row.triangles) || row.triangles <= 0) throw new Error('Invalid detail record ' + id);
    result.set(id, row);
  }
  return result;
}

export function decodeDetail(buffer, record) {
  const { count, layout, triangles } = record;
  if (!Number.isSafeInteger(count) || count < 3 || !Number.isSafeInteger(triangles) || triangles < 1
    || buffer.byteLength !== record.bytes || !Array.isArray(layout)) throw new Error('Invalid detail dimensions');
  let stride = 0;
  const names = new Set();
  for (const { name, size } of layout) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) || /^(instance|foliage)/.test(name) || names.has(name)
      || !Number.isInteger(size) || size < 1 || size > 4) throw new Error('Invalid detail layout');
    names.add(name);
    stride += size;
  }
  if (!['position', 'normal'].every(k => layout.some(a => a.name === k && a.size === 3))
    || 4 * (stride * count + triangles * 3) + count * 8 !== record.bytes) throw new Error('Wrong detail byte ranges');
  const indices = new Uint32Array(buffer, 0, triangles * 3);
  const values = new Float32Array(buffer, indices.byteLength, count * stride);
  const offset = indices.byteLength + values.byteLength;
  const anchors = new Int8Array(buffer, offset, count * 4);
  const motion = new Uint8Array(buffer, offset + count * 4, count * 4);
  if (indices.some(i => i >= count) || values.some(n => !Number.isFinite(n)) || anchors.includes(-128)) {
    throw new Error('Corrupt detail geometry');
  }
  const geo = new BufferGeometry(), data = new InterleavedBuffer(values, stride);
  let start = 0;
  for (const { name, size } of layout) {
    geo.setAttribute(name, new InterleavedBufferAttribute(data, size, start));
    start += size;
  }
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.setAttribute('foliageAnchors', new BufferAttribute(anchors, 4, true));
  geo.setAttribute('foliageMotion', new BufferAttribute(motion, 4, true));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
