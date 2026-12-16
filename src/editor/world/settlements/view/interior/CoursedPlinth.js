const tint = (color, gain) => color.map(c => c * gain);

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
      b.smoothFace(front, [face, face, face, face], color, scale, offset);
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        const side = returns[k];
        b.smoothFace([back[k], back[j], front[j], front[k]], [side, side, face, face], color, scale, offset);
      }
      edge = next;
    }
    y += rise;
  }
}
