import { VESSELS } from './VesselProfiles.generated.js';

const shapes = new Map();

/** One watertight surface of revolution, including the foot, rim and hollow interior. */
export function turnedWare(role) {
  if (shapes.has(role)) return shapes.get(role);
  const { sides, profiles } = VESSELS;
  const { section, tint, tone, roughness, metalness } = profiles[role];
  const positions = [], tones = [], normals = [], uvs = [], indices = [];
  let previous = 0, radius = 0, height = 0;
  for (const [j, [r, y]] of section.entries()) {
    const start = positions.length / 3;
    radius = Math.max(radius, r);
    height = Math.max(height, y);
    const [a, h] = section[Math.max(0, j - 1)];
    const [b, k] = section[Math.min(j + 1, section.length - 1)];
    const lower = Math.hypot(r - a, y - h) || 1, upper = Math.hypot(b - r, k - y) || 1;
    const radial = (y - h) / lower + (k - y) / upper;
    const vertical = (a - r) / lower + (r - b) / upper;
    const length = Math.hypot(radial, vertical);
    for (let i = 0; i < (r ? sides : 1); i++) {
      const angle = 2 * Math.PI * i / sides, x = Math.cos(angle), z = Math.sin(angle);
      positions.push(r * x, y, r * z);
      tones.push(tone[j]);
      normals.push(radial * x / length, vertical / length, radial * z / length);
      uvs.push(r * x, r * z);
    }
    if (j) for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      if (a) indices.push(previous + i, r ? start + i : start, previous + next);
      if (r) indices.push(a ? previous + next : previous, start + i, start + next);
    }
    previous = start;
  }
  const prop = { positions, tones, normals, uvs, indices, finish: [roughness, metalness], minY: 0, size: [2 * radius, height, 2 * radius], tint };
  shapes.set(role, prop);
  return prop;
}
