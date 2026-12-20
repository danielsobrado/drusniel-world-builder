import { createHash } from 'node:crypto';
import { Vector3 } from 'three';
import { decodeDetail } from '../../../src/editor/stylized/forest/closePack.js';

export const digest = data => createHash('sha256').update(data).digest('hex');

export function pack(mesh, source, variant) {
  const count = mesh.attributes.position.values.length / 3;
  const layout = Object.entries(mesh.attributes).map(([name, a]) => ({ name, size: a.size }));
  const stride = layout.reduce((sum, a) => sum + a.size, 0);
  const indices = new Uint32Array(mesh.indices);
  const values = new Float32Array(count * stride);
  const motion = new Uint8Array(count * 4);
  let cursor = 0;
  for (let i = 0; i < count; ++i) {
    for (const { name, size } of layout) {
      for (let j = 0; j < size; ++j) values[cursor++] = mesh.attributes[name].values[i * size + j];
    }
    motion[i * 4] = mesh.motion[i * 2];
    motion[i * 4 + 1] = mesh.motion[i * 2 + 1];
  }
  const bytes = Buffer.concat([Buffer.from(indices.buffer), Buffer.from(values.buffer),
    Buffer.from(new Int8Array(mesh.anchors).buffer), Buffer.from(motion)]);
  const record = { key: source.key, variant, sourceHash: source.hash, prototypeHash: source.prototypeHash, source: source.source, tier: source.tier,
    profile: mesh.profile, family: source.family, route: mesh.route, exposure: variant ? 'open' : 'sheltered', layout, count, triangles: mesh.indices.length / 3, baseTriangles: source.index.length / 3,
    replaced: mesh.replaced, hash: digest(bytes), bytes: bytes.length };
  const geometry = verifyPack(bytes, record);
  record.bounds = [geometry.boundingBox.min.toArray(), geometry.boundingBox.max.toArray()];
  geometry.dispose();
  return { bytes, record };
}

export function verifyPack(bytes, row) {
  if (digest(bytes) !== row.hash) throw new Error('Checksum mismatch ' + row.key);
  const geometry = decodeDetail(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), row);
  const { position, normal } = geometry.attributes;
  const indices = geometry.index.array, seen = new Set();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const key = indices.slice(i, i + 3).sort().join();
    if (seen.has(key)) throw new Error('Repeated triangle ' + row.key);
    seen.add(key);
    a.fromBufferAttribute(position, indices[i]);
    b.fromBufferAttribute(position, indices[i+1]);
    c.fromBufferAttribute(position, indices[i+2]);
    if (b.sub(a).cross(c.sub(a)).lengthSq() <= 1e-20) throw new Error('Degenerate triangle ' + row.key);
  }
  for (let i = 0; i < normal.count; i++) {
    if (Math.abs(a.fromBufferAttribute(normal, i).length() - 1) > 0.02) throw new Error('Invalid normal ' + row.key);
  }
  return geometry;
}
