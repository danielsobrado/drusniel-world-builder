const tint = (color, gain) => color.map(c => c * gain);

function along(a, b, size) {
  const t = Math.min(0.3, size / Math.max(1e-6, Math.hypot(...b.map((v, i) => v - a[i]))));
  return a.map((v, i) => v + (b[i] - v) * t);
}

// Cut one face corner back to the mortar bed without touching the bearing rectangle.
function chippedFace(b, front, back, face, color, scale, offset, spec) {
  const corner = Math.min(3, Math.floor(offset[1] * 4));
  const next = (corner + 1) % 4, opposite = (corner + 2) % 4, prev = (corner + 3) % 4;
  const size = spec.chipSize * (0.5 + offset[1] * 0.5);
  const p = along(front[corner], front[next], size);
  const q = along(front[corner], front[prev], size * 0.73);
  const root = back[corner];
  const u = p.map((v, i) => v - root[i]), v = q.map((w, i) => w - root[i]);
  const n = [u[1]*v[2] - u[2]*v[1], u[2]*v[0] - u[0]*v[2], u[0]*v[1] - u[1]*v[0]];
  const sign = n.reduce((s, x, i) => s + x * face[i], 0) < 0 ? -1 : 1;
  const normal = tint(n, sign / Math.max(1e-9, Math.hypot(...n)));
  b.smoothFace([p, front[next], front[opposite], front[prev]], [face, face, face, face], color, scale, offset);
  b.smoothFace([p, front[prev], q], [face, face, face], color, scale, offset);
  b.smoothFace([root, p, q], [normal, normal, normal], tint(color, 1.08), scale, offset);
  return { corner, p, q };
}

/** Stagger head joints by half a module and close every return onto the mortar bed. */
export function coursedPlinth(b, point, face, length, floor, spec, random, exposure = null) {
  const { courses, seam, projection, width, rock, mortar, cut, scale } = spec;
  const [min, max] = projection;
  if (!courses.length || ![length, ...courses, width, seam, cut, min, max, scale].every(x => Number.isFinite(x) && x > 0)
    || min > max || seam + 2 * cut >= Math.min(...courses, width / 3, length) || length / width > 128) {
    throw new Error('Invalid plinth course');
  }
  const height = courses.reduce((a, c) => a + c, 0);
  b.use('stone').quad(point(0, floor), point(length, floor), point(length, floor + height),
    point(0, floor + height), face, mortar, scale);
  const u = point(1, floor).map((x, i) => x - point(0, floor)[i]);
  const returns = [[0, -1, 0], u, [0, 1, 0], u.map(x => -x)];
  const count = Math.max(1, Math.round(length / width));
  const module = length / count;
  let y = floor;
  for (const [row, rise] of courses.entries()) {
    let edge = 0;
    for (let i = 1; edge < length; i++) {
      const centre = i - (row % 2) / 2;
      const next = centre >= count ? length : module * (centre + (random() - 0.5) * 0.24);
      const depth = min + random() * (max - min);
      const contact = 1 - row / courses.length;
      const exposed = exposure?.((edge + next) / 2) ?? 0;
      const grime = (spec.dirt ?? 0) * contact * (1 - exposed / 2);
      const moss = (spec.moss ?? 0) * contact * exposed * (max - depth) / (max - min || 1);
      const color = tint(rock, (0.85 + random() * 0.3) * (1 - grime));
      if (moss > 0) for (let k = 0; k < 3; k++) color[k] *= 1 + (spec.mossTint[k] - 1) * moss;
      const offset = [random(), random()];
      const back = [], front = [];
      for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        const a = (sx > 0 ? edge : next) + sx * seam / 2;
        const h = (sy > 0 ? y : y + rise) + sy * seam / 2;
        const wear = Math.min(cut, (next - edge - seam) / 3) * (0.4 + random() * 0.6);
        back.push(point(a, h));
        front.push(point(a + sx * wear, h + sy * wear, depth));
      }
      const chip = spec.chipRate > offset[0] ? chippedFace(b, front, back, face, color, scale, offset, spec) : null;
      if (!chip) b.smoothFace(front, [face, face, face, face], color, scale, offset);
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        const side = returns[k];
        b.smoothFace([back[k], back[j], chip?.corner === j ? chip.q : front[j], chip?.corner === k ? chip.p : front[k]], [side, side, face, face], color, scale, offset);
      }
      edge = next;
    }
    y += rise;
  }
}
