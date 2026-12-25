import * as THREE from 'three/webgpu';
import { boulder, facetedCrystal } from '../gen/iceKit.js';
import { createRng } from '../gen/noise.js';

/**
 * Crystal that lights Umbra'kor: a druse grown out of a lump of its own rock. One or two tall prisms stand
 * nearly upright, lesser ones lean out round them, and splints crowd the foot, as quartz grows.
 *
 * The light is painted per vertex as a brightness (`tint`), dim in the root and strong toward the point;
 * GlowCrystalMaterial makes facets, veils and pale edges of it, in the colour the place gives.
 */

const TAU = Math.PI * 2;
const P = (x, y, z) => ({ x, y, z });
/** Brightness at the root and at the point. */
const ROOT = 0.16, POINT = 1.25;

/** One prism from `foot` to `tip`, its light rising along it. `bright` is its own share of the light. */
export function litPrism(foot, tip, radius, { seed, bright = 1, sides = 6, taper = 0.74, tipRatio = 0.26 } = {}) {
  const geometry = facetedCrystal(foot, tip, radius, { sides, taper, tipRatio, twist: 0.05, seed, flare: 0.94 });
  const position = geometry.attributes.position, tint = new Float32Array(position.count * 3);
  const dx = tip.x - foot.x, dy = tip.y - foot.y, dz = tip.z - foot.z, square = dx * dx + dy * dy + dz * dz;
  for (let v = 0; v < position.count; v += 1) {
    const along = ((position.getX(v) - foot.x) * dx + (position.getY(v) - foot.y) * dy + (position.getZ(v) - foot.z) * dz) / square;
    const light = ROOT + (POINT - ROOT) * Math.max(0, Math.min(1, along)) ** 1.25;
    tint.fill(light * bright, v * 3, v * 3 + 3);
  }
  geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  return geometry;
}

/** How many of each stand in a druse: how far out, how long, how thick, how far they lean, how bright. */
const RANKS = [
  { count: [1, 2], out: [0, 0.1], length: [1.25, 1.65], radius: [0.13, 0.17], lean: [0.02, 0.16], bright: [0.95, 1.1] },
  { count: [3, 4], out: [0.13, 0.22], length: [0.65, 1.05], radius: [0.08, 0.12], lean: [0.25, 0.5], bright: [0.75, 1] },
  { count: [6, 9], out: [0.2, 0.36], length: [0.2, 0.45], radius: [0.035, 0.065], lean: [0.45, 0.95], bright: [0.5, 0.85] },
];

/**
 * A druse standing on `at`, about `size` metres across its foot and half as much again in height.
 * @returns {{ prisms: THREE.BufferGeometry[], rock: THREE.BufferGeometry[] }}
 */
export function crystalDruse(at, size) {
  const seed = Math.abs(Math.round(at.x * 131 + at.z * 977 + at.y * 53)) + 1;
  const rng = createRng(seed), range = (lo, hi) => lo + rng() * (hi - lo);
  const prisms = [], turn = range(0, TAU);
  for (const [rank, row] of RANKS.entries()) {
    const count = Math.floor(range(row.count[0], row.count[1] + 1));
    for (let index = 0; index < count; index += 1) {
      const heading = turn + rank * 0.9 + (index + range(-0.28, 0.28)) / count * TAU;
      const out = range(...row.out) * size, length = range(...row.length) * size, lean = range(...row.lean);
      const dx = Math.cos(heading), dz = Math.sin(heading);
      const foot = P(at.x + dx * out, at.y - 0.08 * size, at.z + dz * out);
      const tip = P(foot.x + dx * Math.sin(lean) * length, foot.y + Math.cos(lean) * length, foot.z + dz * Math.sin(lean) * length);
      prisms.push(litPrism(foot, tip, range(...row.radius) * size, { seed: seed + rank * 41 + index * 7, bright: range(...row.bright), tipRatio: range(0.18, 0.34) }));
    }
  }
  const rock = [0, 1, 2].map((index) => {
    const heading = turn + (index + range(-0.2, 0.2)) / 3 * TAU, out = 0.2 * size, wide = range(0.28, 0.38) * size;
    return boulder(P(at.x + Math.cos(heading) * out, at.y - 0.02 * size, at.z + Math.sin(heading) * out), wide, range(0.14, 0.22) * size, wide * range(0.75, 1),
      { seed: seed + index, blocky: 0.55, yaw: heading, maxDetail: 2 });
  });
  return { prisms, rock };
}
