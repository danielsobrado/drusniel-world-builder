import * as THREE from 'three/webgpu';
import { attribute, mx_noise_float, normalViewGeometry, positionLocal, sin, smoothstep, time, uv, vec3, vertexColor } from 'three/tsl';
import { getForgedIronPbrMaps, getWovenCanvasPbrMaps } from '../../../assets/detailPbrMaps.js';
import { boxCorners, cutBlock, PRISM } from '../../../craft/CutStone.js';
import { hashCoords } from '../../../locations/gen/propKit.js';
import { STONE_PALETTES } from '../../../workshop/ProceduralWorkshopMaterials.js';
import { projectedUvAt } from '../../../workshop/WorkshopProjectedUv.js';
import { PLANTING_KINDS } from '../SettlementPlanting.js';
import { WALL_STAIR } from '../SettlementTrim.js';
import { gradeSettlementMaterial } from './SettlementGrade.js';
import { wallPlant } from './SettlementPlantingMesh.js';
import { buildAwningParts, buildShopSignParts } from './SettlementTrimDetails.js';

const WOOD = [0.2, 0.12, 0.07];
const IRON = [0.07, 0.07, 0.08];
/**
 * Painted boards, cloth and fleece, as linear colours. Paint and dye are aged:
 * earth pigments gone chalky in the weather, never a primary — the boards also
 * wear the town's timber grain under them.
 */
const CLOTH_STRIPE = [0.62, 0.58, 0.48];
/** Indexed by config/settlement-gates.yaml; from RAGGED_BANNER on the cloth is torn. */
const BANNER_CLOTH = [[0.3, 0.06, 0.05], [0.06, 0.09, 0.2], [0.07, 0.14, 0.08], [0.32, 0.22, 0.05], [0.16, 0.13, 0.05], [0.12, 0.12, 0.13]];
const RAGGED_BANNER = 4;
/** Trim built of wood, which wears the town's timber set. */
const WOODEN = new Set(['shopSign', 'wallShoring']);
/** Trim of the wall's own stone, which wears the town's stone set. */
const MASONRY = new Set(['wallStair', 'wallButtress', 'wallRepair', 'wallSpout']);
/** Trim of canvas, which is woven and weathered in the shader. */
const CLOTH = new Set(['awning', 'gateBanner']);
/**
 * Canvas over the dye in its vertex colour: darker where rain runs off and dirt
 * gathers, bleached in broad patches where the sun has had it. No weave: at
 * street distance a thread-scale pattern only shimmers.
 */
/** An awning's threads against its stains: at 1 the weave read as a printed check a hand wide. */
const CANVAS_WEAVE = 5;
function canvasColour(weave = 1) {
  const at = uv().div(weave);
  const stain = smoothstep(0.1, 0.6, mx_noise_float(vec3(at.x.mul(2.2), at.y.mul(5.5), 1.3))).mul(0.24);
  const bleach = smoothstep(0, 0.5, mx_noise_float(vec3(at.mul(0.9), 7.1))).mul(0.025);
  return vertexColor().rgb.mul(stain.oneMinus()).add(bleach);
}
const LEAF = [[0.05, 0.13, 0.035], [0.09, 0.2, 0.05], [0.04, 0.1, 0.03], [0.12, 0.24, 0.06]];
const IVY_YELLOWED = [0.26, 0.24, 0.07];
const IVY_STEM = [0.07, 0.05, 0.035];
const FLEECE = [[0.82, 0.8, 0.72], [0.3, 0.26, 0.22]];
const FEATHER = [[0.5, 0.26, 0.1], [0.82, 0.8, 0.74]];

function seeded(seed) {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Flat-shaded boxes and quads gathered into one geometry with vertex colours. */
class TrimBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
  }

  /** A quad a→b→c→d, counter-clockwise seen from its front. */
  quad(a, b, c, d, color) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...normal) || 1;
    for (const point of [a, b, c, a, c, d]) {
      this.positions.push(...point);
      this.normals.push(normal[0] / length, normal[1] / length, normal[2] / length);
      this.colors.push(...color);
    }
  }

  /** A quad a→b→c→d with explicit per-vertex smooth normals. */
  smoothQuad(a, b, c, d, na, nb, nc, nd, color) {
    const verts = [[a, na], [b, nb], [c, nc], [a, na], [c, nc], [d, nd]];
    for (const [p, n] of verts) {
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(n[0] / len, n[1] / len, n[2] / len);
      this.colors.push(...color);
    }
  }

  /** Orthonormal frame (u, v, dir) along vector `a → b`. */
  _frame(a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const dir = [dx / len, dy / len, dz / len];
    const ref = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const ux = dir[1] * ref[2] - dir[2] * ref[1];
    const uy = dir[2] * ref[0] - dir[0] * ref[2];
    const uz = dir[0] * ref[1] - dir[1] * ref[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    const u = [ux / ul, uy / ul, uz / ul];
    const v = [
      dir[1] * u[2] - dir[2] * u[1],
      dir[2] * u[0] - dir[0] * u[2],
      dir[0] * u[1] - dir[1] * u[0],
    ];
    return { u, v, dir };
  }

  /** A true oriented 3D rectangular beam from `a` to `b` (no stair-stepping). */
  beam(a, b, width, depth, color) {
    const { u, v } = this._frame(a, b);
    const hw = width / 2;
    const hd = depth / 2;
    const pt = (origin, su, sv) => [
      origin[0] + u[0] * su * hw + v[0] * sv * hd,
      origin[1] + u[1] * su * hw + v[1] * sv * hd,
      origin[2] + u[2] * su * hw + v[2] * sv * hd,
    ];
    const a0 = pt(a, -1, -1); const a1 = pt(a, 1, -1); const a2 = pt(a, 1, 1); const a3 = pt(a, -1, 1);
    const b0 = pt(b, -1, -1); const b1 = pt(b, 1, -1); const b2 = pt(b, 1, 1); const b3 = pt(b, -1, 1);
    const s = (f) => color.map((c) => c * f);
    this.quad(a0, a1, b1, b0, s(0.95));
    this.quad(a1, a2, b2, b1, s(1.02));
    this.quad(a2, a3, b3, b2, s(0.88));
    this.quad(a3, a0, b0, b3, s(0.82));
    this.quad(a3, a2, a1, a0, s(0.78));
    this.quad(b0, b1, b2, b3, s(1.06));
  }

  /** A smooth-shaded cylinder/frustum from `a` (radius `r0`) to `b` (radius `r1`). */
  cylinder(a, b, r0, r1, sides, color, { caps = true } = {}) {
    const { u, v, dir } = this._frame(a, b);
    const ringPt = (origin, r, ang) => {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      return [
        origin[0] + (u[0] * ca + v[0] * sa) * r,
        origin[1] + (u[1] * ca + v[1] * sa) * r,
        origin[2] + (u[2] * ca + v[2] * sa) * r,
      ];
    };
    const normAt = (ang) => {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      return [u[0] * ca + v[0] * sa, u[1] * ca + v[1] * sa, u[2] * ca + v[2] * sa];
    };
    for (let i = 0; i < sides; i += 1) {
      const ang0 = (Math.PI * 2 * i) / sides;
      const ang1 = (Math.PI * 2 * (i + 1)) / sides;
      const n0 = normAt(ang0);
      const n1 = normAt(ang1);
      const p00 = ringPt(a, r0, ang0);
      const p10 = ringPt(a, r0, ang1);
      const p11 = ringPt(b, r1, ang1);
      const p01 = ringPt(b, r1, ang0);
      this.smoothQuad(p00, p10, p11, p01, n0, n1, n1, n0, color);
      if (caps) {
        const negDir = [-dir[0], -dir[1], -dir[2]];
        this.smoothQuad(a, p10, p00, a, negDir, negDir, negDir, negDir, color);
        this.smoothQuad(b, p01, p11, b, dir, dir, dir, dir, color);
      }
    }
  }

  /** A smooth curved tubular bar swept along a 3D polyline. */
  tube(points, radius, sides, color) {
    for (let i = 0; i < points.length - 1; i += 1) {
      this.cylinder(points[i], points[i + 1], radius, radius, sides, color, { caps: i === 0 || i === points.length - 2 });
    }
  }

  /** A smooth 3D torus ring centred at `center`, lying in the plane perpendicular to `axis`. */
  ring(center, axis, majorR, minorR, majorSides, minorSides, color) {
    const end = [center[0] + axis[0], center[1] + axis[1], center[2] + axis[2]];
    const { u, v, dir } = this._frame(center, end);
    const pointAt = (theta, phi) => {
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const rad = [u[0] * ct + v[0] * st, u[1] * ct + v[1] * st, u[2] * ct + v[2] * st];
      const n = [rad[0] * cp + dir[0] * sp, rad[1] * cp + dir[1] * sp, rad[2] * cp + dir[2] * sp];
      const p = [
        center[0] + rad[0] * majorR + n[0] * minorR,
        center[1] + rad[1] * majorR + n[1] * minorR,
        center[2] + rad[2] * majorR + n[2] * minorR,
      ];
      return [p, n];
    };
    for (let i = 0; i < majorSides; i += 1) {
      const t0 = (Math.PI * 2 * i) / majorSides;
      const t1 = (Math.PI * 2 * (i + 1)) / majorSides;
      for (let j = 0; j < minorSides; j += 1) {
        const p0 = (Math.PI * 2 * j) / minorSides;
        const p1 = (Math.PI * 2 * (j + 1)) / minorSides;
        const [a, na] = pointAt(t0, p0);
        const [b, nb] = pointAt(t1, p0);
        const [c, nc] = pointAt(t1, p1);
        const [d, nd] = pointAt(t0, p1);
        this.smoothQuad(a, b, c, d, na, nb, nc, nd, color);
      }
    }
  }

  /** An axis-aligned box centred on (x, y, z). */
  box(x, y, z, width, height, depth, color) {
    const [x0, x1, y0, y1, z0, z1] = [x - width / 2, x + width / 2, y - height / 2, y + height / 2, z - depth / 2, z + depth / 2];
    const shade = (factor) => color.map((channel) => channel * factor);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], shade(1));
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], shade(0.8));
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], shade(0.9));
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], shade(0.85));
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], shade(1.1));
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], shade(0.6));
  }

  /** A hand-cut stone filling the box centred on (x, y, z); what it loses, it loses inwards. */
  stone(x, y, z, width, height, depth, color) {
    const [w, h, d] = [width / 2, height / 2, depth / 2];
    const { points, normals } = cutBlock(boxCorners(x - w, x + w, y - h, y + h, z - d, z + d), hashCoords(x, y, z, 29));
    for (const point of PRISM) {
      this.positions.push(...points[point]);
      this.normals.push(...normals[point]);
      this.colors.push(...color);
    }
  }

  geometry({ uvDensity = 0 } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.colors), 3));
    const uvs = new Float32Array(this.positions.length / 3 * 2);
    if (uvDensity > 0) {
      for (let vertex = 0; vertex < uvs.length / 2; vertex += 1) {
        const offset = vertex * 3;
        projectedUvAt(uvs, vertex * 2, this.positions[offset], this.positions[offset + 1], this.positions[offset + 2],
          this.normals[offset], this.normals[offset + 1], this.normals[offset + 2], uvDensity);
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }
}

/**
 * Ivy climbing a wall at z = 0: woody stems branching up from the foot, and
 * small leaves clustered along them, thickest low down. Leaves are pointed
 * (a diamond, broad at its base), in deep and sunlit greens with a few
 * yellowed, each turned out from the wall by its own amount — a sheet of
 * same-coloured squares read as paper, not foliage.
 */
function ivyPatch(builder, variant) {
  const random = seeded(variant + 11);
  const spread = 2.4 + variant * 0.5;
  const height = 3 + variant * 0.6;
  const stems = 5 + variant;
  for (let stem = 0; stem < stems; stem += 1) {
    let x = (random() - 0.5) * spread * 0.6;
    let y = 0;
    const top = height * (0.45 + random() * 0.55);
    while (y < top) {
      const step = 0.22 + random() * 0.12;
      const nx = x + (random() - 0.5) * 0.28;
      const ny = y + step;
      // The stem, a dark woody strip on the wall.
      builder.quad([x - 0.012, y, 0.015], [x + 0.012, y, 0.015], [nx + 0.012, ny, 0.015], [nx - 0.012, ny, 0.015], IVY_STEM);
      const leaves = Math.max(1, Math.round((1 - y / height) * 5 + random() * 2));
      for (let leaf = 0; leaf < leaves; leaf += 1) ivyLeaf(builder, random, nx + (random() - 0.5) * 0.4, ny + (random() - 0.5) * 0.2);
      x = nx;
      y = ny;
    }
  }
}

function ivyLeaf(builder, random, x, y) {
  const size = 0.06 + random() * 0.06;
  const out = 0.03 + random() * 0.1;
  const lean = (random() - 0.5) * 0.08;
  const pick = random();
  const colour = pick < 0.06 ? IVY_YELLOWED : LEAF[Math.floor(random() * LEAF.length)];
  const tone = 0.75 + random() * 0.45;
  const shade = colour.map((channel) => channel * tone);
  builder.quad(
    [x, y - size * 0.7, out - 0.02],
    [x + size, y, out + lean],
    [x, y + size * 1.2, out + 0.02],
    [x - size, y, out - lean],
    shade,
  );
}

/** A straight flight rising along +x, each step solid down to the ground. */
function wallStair(builder, stone) {
  const steps = Math.round(WALL_STAIR.height / WALL_STAIR.rise);
  const length = steps * WALL_STAIR.run;
  for (let step = 0; step < steps; step += 1) {
    const [x, under] = [-length / 2 + WALL_STAIR.run * (step + 0.5), WALL_STAIR.rise * step];
    const tone = 0.82 + ((step * 7) % 5) * 0.04;
    // Each tread is a stone of its own on a plain core, set back so that the stone's worn edges show.
    if (step > 0) builder.box(x, under / 2, 0, WALL_STAIR.run, under, WALL_STAIR.width - 0.06, shade(stone, tone));
    builder.stone(x, under + WALL_STAIR.rise / 2, 0, WALL_STAIR.run, WALL_STAIR.rise, WALL_STAIR.width, shade(stone, tone));
  }
}

function sheep(builder, variant) {
  const fleece = FLEECE[variant % FLEECE.length];
  const dark = [0.08, 0.07, 0.06];
  builder.box(0, 0.62, 0, 0.5, 0.48, 0.95, fleece);
  builder.box(0, 0.74, 0.02, 0.56, 0.3, 0.8, fleece.map((channel) => channel * 1.05));
  // Head down, grazing.
  builder.box(0, 0.42, 0.6, 0.2, 0.22, 0.3, dark);
  for (const [x, z] of [[-0.16, 0.32], [0.16, 0.32], [-0.16, -0.32], [0.16, -0.32]]) builder.box(x, 0.2, z, 0.08, 0.4, 0.08, dark);
}

function hen(builder, variant) {
  const feather = FEATHER[variant % FEATHER.length];
  builder.box(0, 0.22, 0, 0.16, 0.18, 0.26, feather);
  builder.box(0, 0.3, -0.15, 0.1, 0.16, 0.08, feather.map((channel) => channel * 0.8));
  builder.box(0, 0.36, 0.14, 0.08, 0.1, 0.09, feather);
  builder.box(0, 0.42, 0.15, 0.03, 0.04, 0.06, [0.6, 0.06, 0.05]);
  builder.box(0, 0.35, 0.21, 0.03, 0.03, 0.05, [0.7, 0.5, 0.1]);
  for (const x of [-0.04, 0.04]) builder.box(x, 0.07, 0, 0.02, 0.14, 0.02, [0.6, 0.45, 0.1]);
}

/** A long pointed banner down a gatehouse face at z = 0, on an iron bar over the passage's flank. */
function gateBanner(builder, variant) {
  const cloth = BANNER_CLOTH[variant % BANNER_CLOTH.length];
  const [half, top, hem, tip] = [0.68, 6.2, 3, 2.4];
  builder.box(0, top + 0.04, 0.18, half * 2 + 0.3, 0.07, 0.07, IRON);
  for (const x of [-half, half]) builder.box(x, top + 0.04, 0.09, 0.07, 0.07, 0.18, IRON);
  builder.quad([-half, hem, 0.18], [half, hem, 0.18], [half, top, 0.18], [-half, top, 0.18], cloth);
  if (variant < RAGGED_BANNER) builder.quad([-half, hem, 0.18], [0, tip, 0.18], [half, hem, 0.18], [0, hem, 0.18], cloth);
  else {
    const random = seeded(variant + 31);
    for (let tear = 0; tear < 5; tear += 1) {
      const x0 = -half + tear * half * 0.4;
      const drop = 0.2 + random() * 0.8;
      builder.quad([x0, hem - drop, 0.18], [x0 + half * 0.32, hem - drop * 0.6, 0.18], [x0 + half * 0.4, hem, 0.18], [x0, hem, 0.18], cloth);
    }
  }
  // A pale band down the middle: the one mark that reads from down the road.
  builder.quad([-0.17, hem - 0.3, 0.19], [0.17, hem - 0.3, 0.19], [0.17, top, 0.19], [-0.17, top, 0.19], CLOTH_STRIPE);
}

/** A rail on two posts with spears stood against it, leaning back from the road side (+z). */
function spearRack(builder, variant) {
  for (const x of [-0.95, 0.95]) builder.box(x, 0.65, 0, 0.1, 1.3, 0.1, WOOD);
  builder.box(0, 1.2, 0, 2, 0.08, 0.08, WOOD);
  builder.box(0, 0.35, 0, 2, 0.08, 0.08, WOOD);
  const spears = 4 + variant;
  for (let index = 0; index < spears; index += 1) {
    const x = -0.7 + 1.4 * index / (spears - 1);
    // Bottom of the shaft out on the ground, the blade over the rail.
    builder.quad([x - 0.035, 0, 0.38], [x + 0.035, 0, 0.38], [x + 0.035, 2.2, -0.2], [x - 0.035, 2.2, -0.2], WOOD);
    builder.quad([x - 0.07, 2.2, -0.2], [x + 0.07, 2.2, -0.2], [x, 2.62, -0.3], [x, 2.62, -0.3], IRON.map((channel) => channel * 3));
  }
}

/** A hitching rail, worn pale along the top, with a trough under some. */
function hitchPost(builder, variant) {
  for (const x of [-0.95, 0.95]) builder.box(x, 0.6, 0, 0.14, 1.2, 0.14, WOOD);
  builder.box(0, 1.08, 0, 2.1, 0.09, 0.09, WOOD.map((channel) => channel * 1.5));
  if (variant === 0) return;
  builder.box(0, 0.24, 0.42, 1.5, 0.48, 0.5, WOOD);
  builder.box(0, 0.46, 0.42, 1.36, 0.05, 0.36, [0.04, 0.07, 0.08]);
}

const shade = (colour, factor) => colour.map((channel) => channel * factor);

/** A block of masonry standing at `y` against a wall at z = 0, laid in courses of two and one stones over a plain core. */
function laidBlock(builder, random, { y, width, height, depth }, colour) {
  const courses = Math.max(1, Math.round(height / 0.42)), rise = height / courses;
  builder.box(0, y + height / 2, (depth - 0.06) / 2, width - 0.12, height - 0.04, depth - 0.06, shade(colour, 0.6));
  for (let course = 0; course < courses; course += 1) {
    const joint = course % 2 ? null : (random() - 0.5) * width * 0.4;
    for (const [from, to] of joint === null ? [[-width / 2, width / 2]] : [[-width / 2, joint], [joint, width / 2]]) {
      builder.stone((from + to) / 2, y + rise * (course + 0.5), depth / 2, to - from - 0.012, rise - 0.012, depth, shade(colour, 0.92 + random() * 0.16));
    }
  }
}

/** Stepped masonry against a wall at z = 0: a plinth, a body and a set-back top. */
function wallButtress(builder, variant, stone) {
  const width = variant === 0 ? 1.5 : 1.9;
  const random = seeded(variant + 71);
  laidBlock(builder, random, { y: 0, width: width + 0.3, height: 0.6, depth: 1.2 }, shade(stone, 0.86));
  laidBlock(builder, random, { y: 0.6, width, height: 2.6, depth: 0.9 }, shade(stone, 0.96));
  laidBlock(builder, random, { y: 3.2, width: width - 0.2, height: 1.1, depth: 0.56 }, shade(stone, 1.02));
  builder.quad([-width / 2 + 0.1, 4.3, 0.56], [width / 2 - 0.1, 4.3, 0.56], [width / 2 - 0.1, 4.75, 0.02], [-width / 2 + 0.1, 4.75, 0.02], shade(stone, 1.1));
}

/** Timber raked against a wall at z = 0, footed in the ground: what holds a scavenged wall up. */
function wallShoring(builder, variant) {
  const reach = 1.6 + variant * 0.5;
  for (const x of [-0.45, 0.45]) {
    const top = 3.6 + x * variant;
    builder.quad([x - 0.11, 0, reach], [x + 0.11, 0, reach], [x + 0.11, top, 0.02], [x - 0.11, top, 0.02], WOOD);
    builder.quad([x - 0.11, top, 0.02], [x - 0.11, 0, reach - 0.2], [x - 0.11, 0, reach], [x - 0.11, top, 0.1], shade(WOOD, 0.7));
  }
  builder.box(0, 1.5, 1.05, 1.3, 0.14, 0.12, WOOD);
  builder.box(0, 0.12, reach, 1.4, 0.24, 0.3, shade(WOOD, 0.8));
}

/**
 * Newer coursed stone let into a wall at z = 0, barely proud of the old. Each
 * course stops at its own length, so the patch feathers out instead of showing
 * a rectangle, and its tone stays within the wall's own stone-to-stone spread.
 */
function wallRepair(builder, variant, stone) {
  const random = seeded(variant + 53);
  const [courses, width] = [5 + variant, 2.6 + variant * 0.5];
  for (let course = 0; course < courses; course += 1) {
    const y = 1.1 + course * 0.36;
    const half = width / 2 * (0.45 + 0.55 * Math.sin((course + 0.5) / courses * Math.PI)) + random() * 0.3;
    let x = -half + (random() - 0.5) * 0.3;
    while (x < half) {
      const length = 0.6 + random() * 0.4;
      builder.stone(x + length / 2, y, 0.02, length - 0.03, 0.33, 0.05, shade(stone, 0.92 + random() * 0.16));
      x += length;
    }
  }
}

/** A stone drain at the wall-walk and the stain it has run down a wall at z = 0. */
function wallSpout(builder, variant, stone) {
  builder.stone(0, 4.7, 0.3, 0.32, 0.22, 0.6, shade(stone, 0.9));
  builder.quad([-0.1, 0.8, 0.015], [0.1, 0.8, 0.015], [0.3, 4.6, 0.015], [-0.3, 4.6, 0.015], [0.03, 0.04, 0.03]);
}

/** Low crossed blades of wild grass and dock herbs tucked into wall-foot seams. */
function weedTuft(builder, variant) {
  const random = seeded(variant + 91);
  const blades = 10 + variant * 3;
  for (let index = 0; index < blades; index += 1) {
    const angle = (index / blades) * Math.PI * 2 + (random() - 0.5) * 0.45;
    const radius = 0.04 + random() * 0.24;
    const bx = Math.cos(angle) * radius;
    const bz = Math.sin(angle) * radius;
    const height = 0.16 + random() * 0.26;
    const halfW = 0.035 + random() * 0.025;
    const lean = 0.08 + random() * 0.14;
    const nx = -Math.sin(angle) * halfW;
    const nz = Math.cos(angle) * halfW;
    const tx = bx + Math.cos(angle) * lean;
    const tz = bz + Math.sin(angle) * lean;
    const leafCol = LEAF[index % LEAF.length];
    builder.quad(
      [bx - nx, -0.02, bz - nz],
      [bx + nx, -0.02, bz + nz],
      [tx + nx * 0.18, height, tz + nz * 0.18],
      [tx - nx * 0.18, height, tz - nz * 0.18],
      leafCol,
    );
  }
}

const BUILDERS = Object.freeze({ ivyPatch, sheep, hen, gateBanner, spearRack, hitchPost, wallButtress, wallShoring, wallRepair, wallSpout, weedTuft,
  ...Object.fromEntries(PLANTING_KINDS.map((kind) => [kind, (builder, variant) => wallPlant(builder, kind, variant, seeded(variant + 131))])) });

/** How far an animal ambles from where it was put, how fast, and how high its step lifts it. */
const GAIT = Object.freeze({ sheep: [1.6, 0.11, 0.03], hen: [0.9, 0.5, 0.05] });

/**
 * A slow amble for a whole animal, in the shader: each instance drifts round
 * its spot on two unrelated clocks and bobs as it steps, out of time with its
 * neighbours by the stable seed its instance carries. No per-frame work.
 */
function amble([range, pace, lift]) {
  const phase = attribute('instanceDither', 'vec3').y.mul(97);
  const clock = time.mul(pace).add(phase);
  return positionLocal.add(vec3(
    sin(clock).mul(range),
    sin(time.mul(pace * 24).add(phase)).abs().mul(lift),
    sin(clock.mul(0.63).add(1.7)).mul(range),
  ));
}

function createTrimPart(builder, role, surfaces, acquire) {
  if (!builder || builder.positions.length === 0) return null;
  const masonry = role === 'stone';
  const wooden = role === 'wood';
  const iron = role === 'iron';
  const cloth = role === 'cloth';
  const set = masonry ? surfaces?.stone ?? null : wooden ? surfaces?.timber ?? null : null;
  const detailPbr = iron ? getForgedIronPbrMaps() : cloth ? getWovenCanvasPbrMaps() : null;
  const material = acquire(role, set, () => {
    const material = new THREE.MeshStandardNodeMaterial({
      color: '#ffffff',
      map: set?.color ?? null,
      normalMap: set?.normal ?? detailPbr?.normal ?? null,
      normalScale: new THREE.Vector2(iron ? 0.85 : cloth ? 0.72 : 1.0, iron ? 0.85 : cloth ? 0.72 : 1.0),
      roughnessMap: set?.arm ?? detailPbr?.arm ?? null,
      metalnessMap: iron ? detailPbr?.arm ?? null : null,
      aoMap: set?.arm ?? detailPbr?.arm ?? null,
      vertexColors: !cloth,
      roughness: iron ? 0.92 : cloth ? 1.0 : set ? 1 : 0.9,
      metalness: iron ? 0.88 : 0,
      envMapIntensity: iron ? 1.05 : cloth ? 0.55 : 0.82,
      side: cloth ? THREE.DoubleSide : THREE.FrontSide,
    });
    material.userData.workshopSlot = masonry ? 'stone' : iron ? 'metal' : 'wood';
    if (masonry) gradeSettlementMaterial(material, 'stone', { plastered: false });
    else if (wooden) gradeSettlementMaterial(material, 'wood', { plastered: false });
    if (cloth) material.colorNode = canvasColour(CANVAS_WEAVE);
    return material;
  });
  const uvDensity = masonry ? 0.58 : iron ? 2.2 : cloth ? 1.6 * CANVAS_WEAVE : set ? 1.1 : 1.0;
  return { geometry: builder.geometry({ uvDensity }), material, matrix: new THREE.Matrix4() };
}

/**
 * One pooled piece of trim as parts the instanced renderers can draw. Colour
 * is per vertex; masonry wears the town's stone set, wooden trim its timber
 * set, forged iron is metallic, and canvas wears the weathered cloth shader.
 *
 * @param {{ kind: string, variant: number, style: { style: string }, surfaces?: { stone?: object, timber?: object } }} entry
 */
export function createSettlementTrimParts(entry, acquire = (_, __, create) => create()) {
  const stone = (STONE_PALETTES[entry.style.style] ?? STONE_PALETTES.granite).base.map((channel) => channel / 255);
  if (entry.kind === 'shopSign' || entry.kind === 'awning') {
    const createBuilder = () => new TrimBuilder();
    const buckets = entry.kind === 'shopSign'
      ? buildShopSignParts(createBuilder, entry.variant)
      : buildAwningParts(createBuilder, entry.variant, stone);
    return Object.entries(buckets)
      .map(([role, builder]) => createTrimPart(builder, role, entry.surfaces, acquire))
      .filter(Boolean);
  }
  const builder = new TrimBuilder();
  const masonry = MASONRY.has(entry.kind);
  if (entry.kind === 'wallStair') wallStair(builder, stone);
  else BUILDERS[entry.kind](builder, entry.variant, stone);
  const wooden = WOODEN.has(entry.kind);
  const set = masonry ? entry.surfaces?.stone ?? null : wooden ? entry.surfaces?.timber ?? null : null;
  const cloth = CLOTH.has(entry.kind);
  const material = acquire('single', set, () => {
    const material = new THREE.MeshStandardNodeMaterial({
      color: '#ffffff',
      map: set?.color ?? null,
      normalMap: set?.normal ?? null,
      roughnessMap: set?.arm ?? null,
      vertexColors: true,
      roughness: set ? 1 : 0.9,
      metalness: 0,
      // Cloth and leaves are single sheets, seen from both sides.
      side: ['awning', 'ivyPatch', 'weedTuft', ...PLANTING_KINDS, 'gateBanner', 'spearRack', 'wallShoring'].includes(entry.kind) ? THREE.DoubleSide : THREE.FrontSide,
    });
    // A leaf is lit as part of its plant's mass, whichever of its faces is seen.
    if (PLANTING_KINDS.includes(entry.kind)) material.normalNode = normalViewGeometry;
    if (GAIT[entry.kind]) material.positionNode = amble(GAIT[entry.kind]);
    material.userData.workshopSlot = masonry ? 'stone' : 'wood';
    // The wall's own stone must take the wall's own grade, or it reads as a patch of another colour.
    if (masonry) gradeSettlementMaterial(material, 'stone', { plastered: false });
    if (cloth) {
      material.colorNode = canvasColour();
      material.vertexColors = false;
    }
    return material;
  });
  const uvDensity = masonry ? 0.58 : set ? 1.1 : cloth ? 1 : 0;
  return [{ geometry: builder.geometry({ uvDensity }), material, matrix: new THREE.Matrix4() }];
}
