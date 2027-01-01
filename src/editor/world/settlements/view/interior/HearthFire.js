/**
 * The fire in a hearth and the flame on a candle, built with an InteriorBuilder
 * in the room's frame: burning logs on a bed of coals (`ember`), crossed flame
 * cards (`flame`) and rising sparks (`sparks`) — materials in FireMaterials.
 *
 * A fire is laid the same on every visit: its layout comes from where it stands.
 */

/** Charred wood: the ember material adds the heat in its cracks. */
const CHAR = [0.085, 0.068, 0.056];
const ASH = [0.2, 0.19, 0.18];
/** Height of the ash bed over the floor: above the hearth's flags, under the coals. */
const ASH_TOP = 0.018;
/** How bright a flame card burns (its vertex colour). */
const HEARTH_FLAME = [1.25, 1.25, 1.25];
const CANDLE_FLAME = [1, 1, 1];
/** Firelight thrown back by the soot behind the flames: dim, soft-edged, moving with them. */
const BACK_GLOW = [0.16, 0.16, 0.16];

/** A stable number in [0, 1) for a spot and a salt. */
const hash = (x, z, salt) => {
  const value = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

/** `planes` cards crossed about an upright axis at (x, z), from `y` up `height`, `width` across. */
function flame(b, x, y, z, width, height, brightness, seed, planes, glow = 0) {
  b.use('flame');
  for (let plane = 0; plane < planes; plane += 1) {
    const angle = Math.PI * (plane / planes + seed);
    const dx = Math.cos(angle) * width / 2;
    const dz = Math.sin(angle) * width / 2;
    b.card([x - dx, y, z - dz], [x + dx, y, z + dz], [x + dx, y + height, z + dz], [x - dx, y + height, z - dz],
      brightness, (seed + plane * 0.37) % 1, glow);
  }
}

/** A log lying from `a` to `c` (frame points), round in section, its ends capped. */
function log(b, a, c, radius, sides = 14) {
  const axis = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const length = Math.hypot(...axis);
  const d = axis.map((value) => value / length);
  // Two directions square to the log: one level, one over it.
  const side = Math.hypot(d[0], d[2]) > 1e-3 ? [-d[2], 0, d[0]].map((value) => value / Math.hypot(d[0], d[2])) : [1, 0, 0];
  const over = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]];
  const ring = (point, angle) => point.map((value, axisIndex) => value
    + (Math.cos(angle) * side[axisIndex] + Math.sin(angle) * over[axisIndex]) * radius);
  const outward = (angle) => [0, 1, 2].map((axisIndex) => Math.cos(angle) * side[axisIndex] + Math.sin(angle) * over[axisIndex]);
  b.use('ember');
  for (let index = 0; index < sides; index += 1) {
    const [a0, a1] = [Math.PI * 2 * index / sides, Math.PI * 2 * (index + 1) / sides];
    b.smoothFace([ring(a, a0), ring(a, a1), ring(c, a1), ring(c, a0)], [outward(a0), outward(a1), outward(a1), outward(a0)], CHAR, 2);
    b.tri(c, ring(c, a0), ring(c, a1), d, CHAR);
    b.tri(a, ring(a, a1), ring(a, a0), d.map((value) => -value), CHAR);
  }
}

/**
 * A fire laid in the firebox whose back wall runs along `z` at `x`: a bed of
 * coals and ash, two logs on it and one across them, flames licking up out of
 * them and sparks rising into the flue.
 */
export function hearthFire(b, x, z, floor) {
  b.use('ember');
  b.slab(x - 0.4, x + 0.4, z + 0.06, z + 0.52, floor + 0.025, true, CHAR, 2.5);
  b.use('plain').slab(x - 0.46, x + 0.46, z + 0.04, z + 0.58, floor + ASH_TOP, true, ASH, 1);
  for (let lump = 0; lump < 7; lump += 1) {
    const cx = x - 0.3 + hash(x, z, lump) * 0.6;
    const cz = z + 0.12 + hash(z, x, lump) * 0.34;
    const size = 0.025 + hash(cx, cz, 3) * 0.03;
    b.use('ember').box(cx - size, cx + size, cz - size, cz + size, floor + 0.02, floor + 0.02 + size * 1.3, CHAR);
  }
  log(b, [x - 0.36, floor + 0.08, z + 0.2], [x + 0.3, floor + 0.07, z + 0.26], 0.065);
  log(b, [x - 0.3, floor + 0.08, z + 0.4], [x + 0.36, floor + 0.08, z + 0.36], 0.06);
  log(b, [x - 0.05, floor + 0.12, z + 0.14], [x + 0.1, floor + 0.19, z + 0.5], 0.055);
  b.hearthCard = true;
  const tongues = [[-0.2, 0.36, 0.22], [-0.06, 0.58, 0.3], [0.08, 0.5, 0.28], [0.22, 0.34, 0.2], [0.01, 0.3, 0.36]];
  tongues.forEach(([dx, height, width], index) => {
    flame(b, x + dx, floor + 0.1, z + 0.3 + (index % 2 ? 0.06 : -0.04), width, height, HEARTH_FLAME, hash(x, z, index + 10), 3);
  });
  b.use('flame').card([x - 0.46, floor + 0.04, z + 0.115], [x + 0.46, floor + 0.04, z + 0.115],
    [x + 0.46, floor + 0.75, z + 0.115], [x - 0.46, floor + 0.75, z + 0.115], BACK_GLOW, hash(x, z, 30));
  b.hearthCard = false;
  b.use('sparks');
  for (let spark = 0; spark < 14; spark += 1) {
    const sx = x - 0.25 + hash(x, z, spark + 20) * 0.5;
    const sz = z + 0.2 + hash(z, x, spark + 20) * 0.2;
    const y = floor + 0.25;
    const seed = hash(sx, sz, spark);
    for (const [ux, uz] of [[0.012, 0], [0, 0.012]]) {
      b.card([sx - ux, y - 0.012, sz - uz], [sx + ux, y - 0.012, sz + uz], [sx + ux, y + 0.012, sz + uz], [sx - ux, y + 0.012, sz - uz], [1, 1, 1], seed);
    }
  }
}

/** Flames standing in a brazier's or a torch's bowl at (x, y, z): a few of the hearth's tongues, `size` across. */
export function bowlFlame(b, x, y, z, size = 0.3) {
  [[-0.28, 0.8, -0.1], [0, 1.25, 0.12], [0.3, 0.9, -0.04]].forEach(([dx, height, dz], index) => {
    flame(b, x + dx * size, y, z + dz * size, size * 0.6, size * height, HEARTH_FLAME, hash(x, z, index + 40), 3);
  });
}

/** A candle's flame on a wick standing at (x, y, z). */
export function candleFlame(b, x, y, z) {
  flame(b, x, y, z, 0.12, 0.1, CANDLE_FLAME, hash(x, z, 1), 2, 0.38);
}
