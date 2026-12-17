const TAU = Math.PI * 2;
const STONE = [0.34, 0.31, 0.26];
const SLATE = [0.11, 0.13, 0.16];
const TILE = [0.34, 0.14, 0.08];
const SNOW = [0.84, 0.88, 0.92];

export function buildRegion(job) {
  const steps = buildRegionSteps(job);
  let result;
  do { result = steps.next(); } while (!result.done);
  return result.value;
}

export function* buildRegionSteps({ clusterId, origin, samples }) {
  const positions = [], normals = [], colors = [], indices = [], uvs = [], ends = [];
  let floor = Infinity, ceiling = -Infinity, span = 0;
  for (const sample of samples) {
    const { x, z, y, radius, snow } = sample;
    const seed = Math.sin((origin.x + x) * 0.37 + (origin.z + z) * 0.71);
    function mass(cx, cz, width, depth, height, sides, wall, roof, taper) {
      const start = positions.length / 3;
      const bottom = y - Math.max(height, width);
      const vertex = (vx, vy, vz, nx, ny, nz, color, ao) => {
        positions.push(vx, vy, vz);
        const length = Math.hypot(nx, ny, nz);
        normals.push(nx / length, ny / length, nz / length);
        const white = snow * Math.max(0, ny / length);
        for (let k = 0; k < 3; k++) colors.push((color[k] * (1-white) + SNOW[k] * white) * ao);
        uvs.push(y, height);
        span = Math.max(span, Math.abs(vx), Math.abs(vz));
      };
      for (let i = 0; i < sides; i++) {
        const angle = i * TAU / sides + seed;
        const dx = Math.cos(angle), dz = Math.sin(angle);
        const r = taper === 1 ? 1 : 0.9 + 0.1 * Math.sin(i * 7 + seed);
        const shade = 0.93 + 0.07 * Math.cos(i + seed);
        vertex(cx + dx*width, bottom, cz + dz*depth, dx, 0, dz, wall, 0.55);
        vertex(cx + dx*width*r*taper, y + height*0.65*r, cz + dz*depth*r*taper,
          dx, 1-taper, dz, roof, shade);
        const a = start + i*2, b = start + ((i + 1) % sides)*2;
        indices.push(a, a+1, b, b, a+1, b+1, a+1, start + sides*2, b+1);
      }
      vertex(cx, y+height, cz, 0, 1, 0, roof, 1);
      floor = Math.min(floor, bottom);
      ceiling = Math.max(ceiling, y + height);
    }
    if (sample.kind === 'town') {
      const roof = sample.tileRoof ? TILE : SLATE;
      const h = 6 + sample.rank * 2;
      if (!sample.gate) {
        const count = 5 + sample.rank * 2;
        for (let i = 0; i < count; i++) {
          const a = i * TAU / count + seed;
          const r = radius * (0.46 + 0.14 * Math.sin(i * 5));
          mass(x + Math.cos(a)*r, z + Math.sin(a)*r, radius*0.36, radius*0.28,
            h * (0.82 + 0.18 * Math.sin(i)), 4, STONE, roof, 1);
        }
        if (sample.walled) mass(x, z, radius, radius, 6, 12, STONE, STONE, 1);
        if (sample.chapel) mass(x + radius*0.22, z, 7, 7, h + 12, 4, STONE, SLATE, 1);
      }
      mass(x, z, radius*0.18, radius*0.16, sample.keep ? h + 20 : h, 5, STONE, roof, 1);
    } else {
      const forest = sample.kind === 'forest';
      const height = forest ? 9 + 14 * sample.forest : 15 + 38 * sample.slope;
      const tint = sample.rgb.map((v, k) => forest ? v * (k === 1 ? 0.84 : 0.64) : v);
      mass(x, z, radius * (forest ? 1 : 0.54), radius*0.76, height, forest ? 9 : 6,
        tint, tint, forest ? 0.79 : 0.45);
    }
    ends.push(indices.length);
    yield;
  }
  if (!ends.length) return null;
  const mid = (ceiling + floor)/2;
  return { kind: 'regional', styleKey: null, clusterId, origin, ends,
    positions: Float32Array.from(positions), normals: Float32Array.from(normals),
    colors: Float32Array.from(colors), uvs: Float32Array.from(uvs),
    indices: positions.length / 3 > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices),
    sphere: { center: [0, mid, 0], radius: Math.hypot(span, span, ceiling - mid) },
    aabb: { minX: -span, maxX: span, minZ: -span, maxZ: span, minY: floor, maxY: ceiling },
    geometricError: Math.max(...samples.map(s => s.radius)) };
}
