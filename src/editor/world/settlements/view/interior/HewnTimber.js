const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const scale = (v, s) => v.map(x => x * s);
const signs = [[-1, -1], [1, -1], [1, -1], [1, 1], [1, 1], [-1, 1], [-1, 1], [-1, -1]];

function cap(b, points, normal, tint, density) {
  for (const indices of [[0, 1, 2, 7], [7, 2, 3, 6], [6, 3, 4, 5]]) {
    b.smoothFace(indices.map(i => points[i]), indices.map(() => normal), tint, density);
  }
}

/** Sweep an octagonal section between two square bearing cuts. Face points out of the wall. */
export function hewnTimber(b, start, end, face, width, depth, spec, timber, random, {
  fixed = false, bevel = spec.bevel, color = timber.frame, caps = true, seat = 0, wear = 0,
} = {}) {
  const delta = end.map((x, i) => x - start[i]);
  const length = Math.hypot(...delta);
  const axis = scale(delta, 1 / length);
  const across = cross(axis, face);
  const clear = length - 2 * seat;
  const inner = Math.ceil(clear / spec.span);
  const spans = inner + (seat > 0 ? 2 : 0);
  if (![length, width, depth, bevel, spec.span].every(x => Number.isFinite(x) && x > 0)
    || !(clear > 0 && seat >= 0) || !face.every(Number.isFinite) || spans > 64
    || Math.abs(Math.hypot(...face) - 1) > 1e-6 || Math.abs(Math.hypot(...across) - 1) > 1e-6
    || ![spec.bow, spec.taper, spec.twist].every(x => Number.isFinite(x) && x >= 0)
    || spec.twist > Math.PI / 12) throw new Error('Invalid timber profile');

  const { grainScale, boardTone, endTone } = timber;
  const tint = scale(color, boardTone[0] + random() * (boardTone[1] - boardTone[0]));
  const radius = Math.min(bevel, width / 4, depth / 4, length / 4) * (0.8 + random() * 0.2);
  const bow = (random() * 2 - 1) * Math.min(spec.bow, width / 10);
  const taper = random() * Math.min(spec.taper, width / 10);
  const twist = (random() * 2 - 1) * spec.twist;
  const u = random(), v = random();
  const count = (spans + 1) * 9;
  const base = count <= b.batches.maxVertices ? b.reserveVertices(count) : null;
  let previous, capFirst;
  function vertex(ring, j) {
    b.vertex(ring.points[j % 8], ring.normals[j % 8], ring.tint, u + ring.arc[j] * grainScale, ring.v);
  }
  for (let i = 0; i <= spans; i++) {
    const t = Math.max(0, Math.min(1, (i - (seat > 0 ? 1 : 0)) / inner));
    const distance = i === 0 ? 0 : i === spans ? length : seat + t * clear;
    const weight = fixed ? 0 : 4 * t * (1 - t);
    const angle = twist * weight, c = Math.cos(angle), s = Math.sin(angle);
    const half = width / 2 - taper * weight * t;
    const h = depth / 2;
    // Keep the entire section between the ceiling and the original soffit.
    const fit = h / (h * c + half * Math.abs(s));
    const worn = wear ? scale(tint, 1 + wear * 4 * t * (1 - t)) : tint;
    // The two vertices of a damaged arris retreat together. Leave seats and fitted joints intact.
    const chipped = !fixed && t > 0 && t < 1 && (u + i * 0.61803398875) % 1 < spec.chipRate;
    const corner = Math.floor(((v + t) % 1) * 4);
    const ring = { tint: worn, points: [], normals: [], arc: [0], v: v + distance * grainScale };
    for (const [j, [sx, sy]] of signs.entries()) {
      const side = j === 2 || j === 3 || j === 6 || j === 7;
      const nick = chipped && ((j + 1) % 8 >> 1) === corner;
      const cut = nick ? Math.max(radius, Math.min(spec.chipSize * (0.3 + v * 0.4), half * 0.65, h * 0.65)) : radius;
      const x = sx * (side ? half : half - cut), y = sy * (side ? h - cut : h);
      const a = x * c - y * s + bow * weight, d = (x * s + y * c) * fit;
      ring.points.push(start.map((p, k) => p + axis[k] * distance + across[k] * a + face[k] * d));
      const n = across.map((p, k) => side ? sx * (p * c + face[k] * s / fit) : sy * (face[k] * c / fit - p * s));
      ring.normals.push(scale(n, 1 / Math.hypot(...n)));
      ring.arc.push(ring.arc[j] + (j % 2 ? radius * Math.SQRT2 : 2 * ((side ? h : half) - radius)));
    }
    if (base !== null) for (let j = 0; j <= 8; j++) vertex(ring, j);
    if (previous) for (let j = 0; j < 8; j++) {
      if (base === null) {
        const a = b.reserveVertices(4);
        vertex(previous, j);
        vertex(previous, j + 1);
        vertex(ring, j + 1);
        vertex(ring, j);
        b.group.indices.push(a, a + 1, a + 2);
        b.group.indices.push(a, a + 2, a + 3);
      } else {
        const a = base + (i - 1) * 9 + j;
        b.group.indices.push(a, a + 1, a + 10);
        b.group.indices.push(a, a + 10, a + 9);
      }
    }
    previous = ring;
    if (!i && caps) capFirst = ring.points;
  }
  if (caps) {
    const endTint = scale(tint, endTone);
    cap(b, capFirst, scale(axis, -1), endTint, grainScale);
    cap(b, previous.points, axis, endTint, grainScale);
  }
}
