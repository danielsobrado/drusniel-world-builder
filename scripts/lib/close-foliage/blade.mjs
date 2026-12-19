import { Vector3 } from 'three';
import { rightAxis } from './growth.mjs';

const radians = Math.PI / 180;

export function blade(out, base, axis, branch, length, width, segments, droop, twist, fold, phase, donor) {
  const right = rightAxis(axis, branch);
  const normal = right.clone().cross(axis).normalize();
  let last;
  for (let i = 0; i <= segments; ++i) {
    const t = i / segments, wave = Math.sin(Math.PI * t);
    const columns = i === 0 || i === segments ? [0] : [-1, 0, 1];
    const row = columns.map(u => {
      const w = u * width * 0.5 * wave ** 0.8 * (1 + u * (phase < 0.5 ? -0.06 : 0.06));
      const direction = right.clone().applyAxisAngle(axis, twist * t);
      const p = base.clone().addScaledVector(axis, t * length).addScaledVector(direction, w)
        .addScaledVector(normal, (1 - Math.abs(u)) * fold * width * wave - droop * length * t * t);
      const n = normal.clone().addScaledVector(axis, 2 * droop * t).addScaledVector(direction, u * fold * 2).normalize();
      return out.vertex(p, n, axis, branch, phase, t, [donor], [1], [(1 + u) / 2, t]);
    });
    if (last) for (let j = 0; j < 2; j++) {
      if (last.length > 1) out.indices.push(last[j], last[j + 1], row[j] ?? row[0]);
      if (row.length > 1) out.indices.push(last[j + 1] ?? last[0], row[j + 1], row[j]);
    }
    last = row;
  }
}

export function twig(out, a, b, r0, r1, donor, phase) {
  const direction = b.clone().sub(a).normalize(), right = rightAxis(direction);
  const rings = [a, b].map((p, i) => Array.from({ length: 4 }, (_, j) => {
    const n = right.clone().applyAxisAngle(direction, j * Math.PI / 2);
    return out.vertex(p.clone().addScaledVector(n, i ? r1 : r0), n, n, direction, phase, 0, [donor], [1], [j / 4, i]);
  }));
  for (let j = 0; j < 4; ++j) {
    const k = (j + 1) % 4;
    out.indices.push(rings[0][j], rings[0][k], rings[1][j], rings[0][k], rings[1][k], rings[1][j]);
  }
}

export function spray(out, config, name, start, end, radius, donor, random, age) {
  const g = config.growth, p = config.profiles[name];
  const parent = end.clone().sub(start).normalize(), right = rightAxis(parent);
  const tropical = name === 'tropical', needle = name === 'boreal';
  const count = needle ? 3 : p.leaves;
  const phase = random();
  for (let i = 0; i < count; ++i) {
    const at = start.clone().lerp(end, 0.4 + 0.6 * (i + 0.5) / count);
    const side = right.clone().applyAxisAngle(parent, (i * p.angle + random() * 12 - 6) * radians);
    const tilt = (35 + random() * 16 - 8) * radians;
    const direction = parent.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt));
    const length = Math.min(tropical ? g.length[2] : g.length[1], Math.max(g.length[0], radius * 0.38))
      * (0.88 + age * 0.2) * (0.85 + random() * 0.30);
    const segments = needle ? g.rows.small : tropical ? length > 0.24 ? g.rows.large : g.rows.tropical : g.rows.temperate;
    blade(out, at, direction, parent, length, length * (needle ? 0.24 : tropical ? 0.55 : g.width), segments,
      p.droop * (0.85 + age * 0.3), (2 * random() - 1) * g.twistDegrees * radians, g.fold, phase, donor);
  }
}

export function frond(out, config, start, end, donor, random) {
  const axis = end.clone().sub(start).normalize(), side = rightAxis(axis);
  const length = start.distanceTo(end), phase = random();
  for (let i = 0; i < 7; ++i) {
    const t = 0.15 + 0.75 * i / 6;
    for (const sign of [-1, 1]) {
      const direction = new Vector3().copy(axis).multiplyScalar(0.45).addScaledVector(side, sign).normalize();
      blade(out, start.clone().lerp(end, t), direction, axis, length * 0.23 * (1 - i * 0.55 / 6),
        length * 0.07, 2, 0.14, 0, config.growth.fold, phase, donor);
    }
  }
  blade(out, end, axis, side, length * 0.12, length * 0.06, 2, 0.1, 0, config.growth.fold, phase, donor);
}
