import { DensityGrid } from '../../../locations/gen/DensityGrid.js';
import { fbm3, valueNoise3 } from '../../../locations/gen/noise.js';
import { createRandom } from '../../../workshop/ProceduralRandom.js';

/**
 * A small cave of beasts: a heap of rock with a way in and one chamber, its floor the ground it stands on. One volume
 * gives both what is drawn (raiseDen) and what is solid. Metres, in the workshop's frame: front toward +z.
 */

export const DEN_VARIANTS = 3;
const FOOTPRINT = [11.4, 12.6], BURIED = 1.2, HIGHEST = 5.6;
/** The way in: half its width, and its height in the middle. */
const MOUTH = Object.freeze({ half: 1.25, height: 2.3, z: 4.9 });
/** Metres the rock is uneven by, as ledges and as roughness; the flat faces each mass has broken to, and how near its middle they cut. */
const LEDGES = 0.5, ROUGH = 0.26, FACES = 13, CUT = [0.7, 0.98];

/** Rock masses `[x, y, z, half width, half height, half depth]`, and the chamber behind the way in, by variant. */
const VARIANTS = Object.freeze([
  { rock: [[0, 0.4, -1.4, 4.7, 4.2, 4.1], [-2.5, 0.2, 2, 2.2, 2.9, 2.5], [2.6, 0, 1.8, 2.1, 2.3, 2.6], [0.3, 2.7, 2, 2.5, 1.3, 2.4]], chamber: [0, -1.4, 2.8, 2.6, 2.5] },
  { rock: [[-0.6, 0.2, -1.5, 4.5, 3.6, 4.1], [2.7, 0.6, -0.4, 2.3, 4.1, 2.8], [-2.6, 0, 2.1, 2.1, 2.1, 2.4], [2.5, 0, 2.4, 1.9, 2.8, 2.1], [0, 2.6, 2.1, 2.6, 1.1, 2]], chamber: [-0.3, -1.5, 2.7, 2.4, 2.4] },
  { rock: [[0.3, 0, -1.2, 4.8, 3.8, 4.4], [-2.8, 0.4, 1.1, 2, 3.7, 3], [2.7, 0, 2.3, 2, 2, 2.2], [-0.3, 2.8, 1.9, 2.6, 1.2, 2.3]], chamber: [0.2, -1.3, 2.9, 2.5, 2.6] },
]);

/** Metres from an egg-shaped mass, near enough for drawing. */
function outOf([cx, cy, cz, a, b, c], x, y, z) {
  const dx = (x - cx) / a, dy = (y - cy) / b, dz = (z - cz) / c;
  return (Math.hypot(dx, dy, dz) - 1) * Math.min(a, b, c);
}

/** The faces a mass has split along: which way each looks, and how far out it lies as a share of the mass. */
const facesOf = (random) => Array.from({ length: FACES }, () => {
  const turn = random() * Math.PI * 2, up = random() * 1.1 - 0.15, flat = Math.sqrt(1 - Math.min(1, up * up));
  return [Math.sin(turn) * flat, up, Math.cos(turn) * flat, CUT[0] + (CUT[1] - CUT[0]) * random()];
});

/** Metres from a mass broken along its faces. */
function outOfBroken(mass, faces, x, y, z) {
  const [cx, cy, cz, a, b, c] = mass, dx = (x - cx) / a, dy = (y - cy) / b, dz = (z - cz) / c;
  let furthest = Math.hypot(dx, dy, dz) - 1;
  for (const [nx, ny, nz, at] of faces) furthest = Math.max(furthest, dx * nx + dy * ny + dz * nz - at);
  return furthest * Math.min(a, b, c);
}

/** Metres inside the hollow: positive in the chamber and in the way to it. */
function hollow([cx, cz, a, b, c], x, y, z) {
  const chamber = -outOf([cx, 0, cz, a, b, c], x, y, z);
  // The way in is a rounded arch that runs from the chamber out past the rock.
  const t = Math.min(1, Math.max(0, (z - cz) / (MOUTH.z - cz))), along = cx * (1 - t), { half, height } = MOUTH;
  const arch = (1 - Math.hypot((x - along) / half, Math.max(0, y) / height)) * half;
  return Math.max(chamber, Math.min(arch, z - cz));
}

const SEED = 0x3d1f;
const box = (min, max) => ({ min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] } });
const MADE = new Map();

/** The rock of a variant at `voxel` metres. */
export function denGrid(variant, voxel) {
  const form = variant % DEN_VARIANTS, key = `${form}|${voxel}`;
  if (MADE.has(key)) return MADE.get(key);
  const { rock, chamber } = VARIANTS[form], [half, deep] = FOOTPRINT.map((metres) => metres / 2), seed = SEED + form * 31;
  const all = box([-half, -BURIED, -deep], [half, HIGHEST, deep]), grid = new DensityGrid({ ...all, voxel, open: true });
  grid.carve({ box: all, air: () => Infinity });
  const random = createRandom(seed), masses = rock.map((mass) => [mass, facesOf(random)]);
  // Nothing leaves the plot.
  const within = (x, z) => Math.max(Math.abs(x) - half, Math.abs(z) - deep) + 0.35;
  grid.fill({ box: all, solid(x, y, z) {
    const ledge = valueNoise3(x * 0.8, y * 1.7, z * 0.8, seed), step = ledge * ledge * (3 - 2 * ledge);
    const uneven = (step - 0.5) * LEDGES + (fbm3(x * 1.1, y * 1.1, z * 1.1, seed, 3) - 0.5) * ROUGH * 2;
    // What is under the ground stands as wide as what is on it.
    return Math.max(Math.min(...masses.map(([mass, faces]) => outOfBroken(mass, faces, x, Math.max(y, mass[1]), z))) + uneven, within(x, z));
  } });
  grid.carve({ box: all, air: (x, y, z) => hollow(chamber, x, y, z) + (fbm3(x * 1.1, y * 1.1, z * 1.1, seed + 7, 2) - 0.5) * ROUGH });
  MADE.set(key, grid);
  return grid;
}

export function denForm(variant) {
  const [x, z] = VARIANTS[variant % DEN_VARIANTS].chamber;
  return { footprint: FOOTPRINT, height: 4.6, entrance: { x: 0, z: MOUTH.z, width: MOUTH.half * 2, height: MOUTH.height }, chamber: { x, z } };
}

const CELL = 0.5, HEAD = 1.85, STOREY = 0.6;

/** What one column of the rock is to a walker: how high it stands from the ground, or where the roof over it begins and ends. */
function columnAt(grid, x, z) {
  let low = null, high = null, blocked = false;
  for (let y = 0.35; y < HIGHEST; y += STOREY / 2) {
    if (grid.sample(x, y, z) >= 0) continue;
    if (low === null) low = y;
    high = y;
    if (y < HEAD) blocked = true;
  }
  if (high === null) return null;
  const top = Math.ceil(high / STOREY) * STOREY;
  return blocked ? `0|${top}` : `${Math.max(HEAD + 0.1, Math.floor(low / STOREY) * STOREY)}|${top}`;
}

/** What stands solid: like columns joined into boxes. */
export function denSolids(variant) {
  const grid = denGrid(variant, 0.35), across = Math.floor(FOOTPRINT[0] / CELL), deep = Math.floor(FOOTPRINT[1] / CELL), solids = [];
  const at = (index, count) => (index - (count - 1) / 2) * CELL;
  const cells = Array.from({ length: deep }, (_, row) => Array.from({ length: across }, (__, column) => columnAt(grid, at(column, across), at(row, deep))));
  for (let row = 0; row < deep; row += 1) for (let column = 0; column < across; column += 1) {
    const kind = cells[row][column];
    if (!kind) continue;
    let wide = 1, long = 1;
    while (cells[row][column + wide] === kind) wide += 1;
    while (row + long < deep && cells[row + long].slice(column, column + wide).every((other) => other === kind)) long += 1;
    for (let z = row; z < row + long; z += 1) cells[z].fill(null, column, column + wide);
    const [y, top] = kind.split('|').map(Number);
    solids.push({ x: at(column + (wide - 1) / 2, across), z: at(row + (long - 1) / 2, deep), y, width: wide * CELL, depth: long * CELL, height: top - y });
  }
  return solids;
}
