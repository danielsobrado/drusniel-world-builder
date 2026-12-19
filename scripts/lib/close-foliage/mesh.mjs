import { Box3, Vector3, Euler, Quaternion } from 'three';

export function octEncode(n) {
  const sum = Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z);
  if (!(sum > 0)) return [0, 127];
  let x = n.x / sum, y = n.y / sum;
  if (n.z < 0) [x, y] = [(1 - Math.abs(y)) * (Math.sign(x) || 1), (1 - Math.abs(x)) * (Math.sign(y) || 1)];
  return [Math.round(x * 127), Math.round(y * 127)];
}

export function position(source, i) {
  return new Vector3().fromArray(source.attributes.position.values, i * 3);
}

export function writer(source) {
  const attributes = Object.fromEntries(Object.entries(source.attributes).map(([k, a]) => [k, { size: a.size, values: [] }]));
  const anchors = [], motion = [], indices = [];
  const box = new Box3().setFromArray(source.attributes.position.values);
  const center = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
  const scale = Math.max(size.x, size.y, size.z);
  const fitted = source.fit.map(([x, y, z, w, h, d, rx, ry, rz]) => ({
    center: new Vector3(x, y, z).multiplyScalar(scale).add(center),
    radii: new Vector3(w, h, d).multiplyScalar(scale).max(new Vector3(1e-4, 1e-4, 1e-4)),
    rotation: new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'ZYX')),
  }));
  function branchAt(p) {
    if (!fitted.length) return p.clone().sub(center).normalize();
    const pairs = fitted.map(f => {
      const rel = p.clone().sub(f.center).applyQuaternion(f.rotation.clone().invert()).divide(f.radii);
      const d = Math.max(0.01, rel.lengthSq());
      return { d, n: rel.divide(f.radii).applyQuaternion(f.rotation).normalize().divideScalar(d) };
    }).sort((a, b) => a.d - b.d);
    return pairs[0].n.add(pairs[1]?.n ?? new Vector3()).normalize();
  }
  function vertex(p, normal, spray, branch, phase, t, ids, weights, uv) {
    const index = attributes.position.values.length / 3;
    const extra = { position: p.toArray().map(n => Math.round(n * 1e5) / 1e5), normal: normal.toArray(), uv };
    for (const [name, a] of Object.entries(attributes)) {
      if (extra[name]) a.values.push(...extra[name]);
      else for (let c = 0; c < a.size; ++c) {
        a.values.push(ids.reduce((v, id, k) => v + source.attributes[name].values[id * a.size + c] * weights[k], 0));
      }
    }
    anchors.push(...octEncode(spray), ...octEncode(branch));
    motion.push(Math.round(255 * phase), Math.round(255 * t));
    return index;
  }
  const copies = new Map();
  function original(i, p = position(source, i)) {
    if (copies.has(i)) return copies.get(i);
    const n = new Vector3().fromArray(source.attributes.normal.values, i * 3);
    const branch = branchAt(p);
    const id = vertex(p, n, branch, branch, 0, 0, [i], [1]);
    copies.set(i, id);
    return id;
  }
  return { attributes, anchors, motion, indices, vertex, original, branchAt, box, center };
}
