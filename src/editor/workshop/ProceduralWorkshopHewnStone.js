import * as THREE from 'three/webgpu';
import { applyWorkshopProjectedUv, transformGeometry } from './ProceduralWorkshopGeometry.js';
import { applyUnitShading } from './ProceduralWorkshopMaterials.js';
import { addStone } from './ProceduralWorkshopMasonry.js';
import { toneStone } from './ProceduralWorkshopStoneAgeing.js';
import { createRandom, mixSeed } from './ProceduralRandom.js';

/**
 * One dressing stone cut by hand: corner stones, jambs, arches, lintels and sills.
 *
 * Field masonry is a bevelled quad. A dressing is larger and seen closer, so it has an outline of its own, with
 * corners worn round by different amounts and edges that wander, and a face that swells softly out of them.
 * The outline only ever leaves its quad inwards: a stone never reaches into an opening or its neighbour.
 */

/** A corner's rounding as a share of the stone's lesser side: most are worn, some have lost a good piece. */
const ROUND = Object.freeze([0.07, 0.15]), ROUND_LOST = Object.freeze([0.24, 0.4]), LOST_SHARE = 0.14;
/** How far an edge wanders in from its quad, as a share of the lesser side. */
const WANDER = 0.05;
/** The swelling edge of the face, as a share of the lesser side, and its bounds in metres. */
const SWELL = 0.1, SWELL_LEAST = 0.014, SWELL_MOST = 0.045;
/** Beds the dressings come from, over the wall's own stone and brighter than it: pale, ochre, rose and grey. */
const BEDS = Object.freeze([[1.5, 1.44, 1.32], [1.52, 1.34, 1.02], [1.5, 1.24, 1.04], [1.28, 1.26, 1.2], [1.52, 1.4, 1.14]]);
const UNEVEN = 0.2;
/** How much of the wall's dirt a dressing takes: it stands proud of the runs, and is of better stone. */
const SOILED = 0.42;
const SEED = 0x4e3a91;

const between = (random, [low, high]) => low + random() * (high - low);

/** The outline of a stone inside `corners`, four points anticlockwise. */
export function hewnOutline(corners, random) {
  const side = (index) => Math.hypot(corners[(index + 1) % 4][0] - corners[index][0], corners[(index + 1) % 4][1] - corners[index][1]);
  const lesser = Math.min(side(0), side(1), side(2), side(3));
  const lost = corners.map(() => random() < LOST_SHARE), cuts = lost.map((gone) => lesser * between(random, gone ? ROUND_LOST : ROUND));
  const outline = [];
  corners.forEach((corner, index) => {
    const before = corners[(index + 3) % 4], after = corners[(index + 1) % 4], length = side(index);
    const toward = ([x, y], distance) => {
      const far = Math.hypot(x - corner[0], y - corner[1]);
      return [corner[0] + (x - corner[0]) / far * distance, corner[1] + (y - corner[1]) / far * distance];
    };
    const from = toward(before, cuts[index]), to = toward(after, cuts[index] * (0.8 + random() * 0.4));
    outline.push(from);
    // Where a piece is gone the break shows a middle of its own, between its ends and the corner it replaces.
    if (lost[index]) outline.push([0, 1].map((axis) => corner[axis] * 0.42 + (from[axis] + to[axis]) * 0.29));
    outline.push(to);
    const at = 0.36 + random() * 0.28, inward = lesser * WANDER * random();
    const along = [(after[0] - corner[0]) / length, (after[1] - corner[1]) / length];
    outline.push([corner[0] + along[0] * length * at - along[1] * inward, corner[1] + along[1] * length * at + along[0] * inward]);
  });
  return outline;
}

/** The outline drawn in by `distance` towards its middle. */
function drawnIn(outline, [middleX, middleY], [halfWidth, halfHeight], distance) {
  const x = 1 - Math.min(0.6, distance / halfWidth), y = 1 - Math.min(0.6, distance / halfHeight);
  return outline.map((point) => [middleX + (point[0] - middleX) * x, middleY + (point[1] - middleY) * y]);
}

/** The stone itself, its face along +Z; `wraps` also rounds its back, for a stone seen from two sides, and `closed` only closes it. */
function hewnGeometry(outline, depth, { wraps, closed }) {
  const count = outline.length, xs = outline.map(([x]) => x), ys = outline.map(([, y]) => y);
  const low = [Math.min(...xs), Math.min(...ys)], high = [Math.max(...xs), Math.max(...ys)];
  const middle = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2], half = [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2];
  const swell = Math.min(SWELL_MOST, depth * 0.3, Math.max(SWELL_LEAST, Math.min(...half) * 2 * SWELL));
  const out = outline.map((_, index) => {
    const before = outline[(index + count - 1) % count], after = outline[(index + 1) % count];
    const x = after[1] - before[1], y = before[0] - after[0], length = Math.hypot(x, y) || 1;
    return [x / length, y / length];
  });
  const ring = (inset, z, lean) => {
    const flat = Math.cos(lean), up = Math.sin(lean);
    return drawnIn(outline, middle, half, inset).map(([x, y], index) => ({ at: [x, y, z], normal: [out[index][0] * flat, out[index][1] * flat, up] }));
  };
  const front = depth / 2, rings = [];
  if (wraps) rings.push(ring(swell * 0.7, -front, -Math.PI / 3), ring(0, -front + swell * 0.7, 0));
  else rings.push(ring(0, -front, 0));
  rings.push(ring(0, front - swell, 0), ring(swell * 0.3, front - swell * 0.3, Math.PI / 4), ring(swell, front, Math.PI * 0.45));
  const positions = [], normals = [];
  const triangle = (...points) => { for (const { at, normal } of points) { positions.push(...at); normals.push(...normal); } };
  for (let level = 1; level < rings.length; level += 1) {
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count, [a, b, c, d] = [rings[level - 1][index], rings[level - 1][next], rings[level][next], rings[level][index]];
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  const face = { at: [...middle, front + swell * 0.12], normal: [0, 0, 1] }, back = { at: [...middle, -front], normal: [0, 0, -1] };
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count, flat = (point) => ({ at: point.at, normal: [0, 0, -1] });
    triangle(rings.at(-1)[index], rings.at(-1)[next], face);
    if (wraps || closed) triangle(flat(rings[0][next]), flat(rings[0][index]), back);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

/** Projects the texture by each triangle's own plane: by the soft normals, one triangle would take two projections. */
function projectFlat(geometry) {
  const soft = geometry.getAttribute('normal');
  geometry.deleteAttribute('normal');
  geometry.computeVertexNormals();
  applyWorkshopProjectedUv(geometry);
  geometry.setAttribute('normal', soft);
  return geometry;
}

/** The colour of a dressing stone: its bed's, some darker than others, under what the years did to it. */
function hewnTone(random, aged, own) {
  const drawn = BEDS[Math.floor(random() * BEDS.length)], bed = own ? [1, 1, 1] : drawn, shade = 1 - UNEVEN * random();
  return bed.map((channel, index) => channel * shade * (aged ? 1 - SOILED + SOILED * aged.tone[index] : 1));
}

/**
 * Adds one dressing stone.
 *
 * @param {object[]} target
 * @param {object} recipe
 * @param {{ corners: number[][], depth: number, position: number[], rotation?: number[] }} stone its quad round `position`,
 *   anticlockwise from the lower left, in its own plane
 * @param {number} stableIndex
 * @param {{ heightRatio?: number, wraps?: boolean, closed?: boolean, aged?: ?object, category?: string, own?: boolean }} [options]
 *   `own`: of the wall's own stone, not of a paler bed
 */
export function addHewnStone(target, recipe, { corners, depth, position, rotation = [0, 0, 0] }, stableIndex, {
  heightRatio = 0.5, wraps = false, closed = false, aged = null, category = 'quoin', own = false,
} = {}) {
  const random = createRandom(mixSeed(recipe.seed ^ SEED, stableIndex));
  if (recipe.detail < 2) {
    // Far away a dressing is a plain block, which costs a third as much.
    const xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y);
    addStone(target, recipe, { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), depth, corners, position, rotation },
      stableIndex, heightRatio, category);
    toneStone(target.at(-1), hewnTone(random, aged, own));
  } else {
    const geometry = projectFlat(transformGeometry(hewnGeometry(hewnOutline(corners, random), depth, { wraps, closed }), { position, rotation }));
    target.push(toneStone(applyUnitShading(geometry, recipe, { stableIndex, heightRatio, depth }), hewnTone(random, aged, own)));
  }
  // Its quad was cut to the opening it dresses.
  target.at(-1).userData.clearsOpenings = true;
  return target.at(-1);
}
