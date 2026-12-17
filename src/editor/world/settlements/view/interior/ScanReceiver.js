/** Insert one bearing and three falloff samples without touching the source edges or atlas seams. */
export function refineReceiver(scan, scale, hits) {
  if (!hits?.length) return scan;
  const { positions, normals, uvs, indices } = scan;
  const p = Array.from(positions), n = Array.from(normals), uv = Array.from(uvs), faces = Array.from(indices);
  const tones = scan.tones?.slice();
  const split = new Set();
  for (const { face, u, v, reach } of hits) {
    if (split.has(face) || Math.min(u, v, 1 - u - v) <= Number.EPSILON) continue;
    const corners = indices.slice(face, face + 3);
    const center = p.length / 3;
    const append = (data, stride, index, fraction) => {
      for (let k = 0; k < stride; k++) {
        const value = data[corners[0] * stride + k] * (1 - u - v)
          + data[corners[1] * stride + k] * u + data[corners[2] * stride + k] * v;
        data.push(value + (data[index * stride + k] - value) * fraction);
      }
    };
    const vertex = (index, fraction) => {
      append(p, 3, index, fraction);
      append(n, 3, index, fraction);
      append(uv, 2, index, fraction);
      if (tones) append(tones, 1, index, fraction);
    };
    vertex(corners[0], 0);
    const ring = [];
    for (const index of corners) {
      const length = Math.hypot((p[index * 3] - p[center * 3]) * scale[0], (p[index * 3 + 2] - p[center * 3 + 2]) * scale[2]);
      if (length <= reach) ring.push(index);
      else {
        ring.push(p.length / 3);
        vertex(index, reach / length);
      }
    }
    split.add(face);
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, a = corners[i], b = corners[j], l = ring[i], r = ring[j];
      if (!i) {
        faces[face] = center;
        faces[face + 1] = l;
        faces[face + 2] = r;
      } else faces.push(center, l, r);
      if (l !== a) faces.push(l, a, b);
      if (r !== b) faces.push(l, b, r);
    }
  }
  return { ...scan, positions: p, tones, normals: n, uvs: uv, indices: faces };
}
