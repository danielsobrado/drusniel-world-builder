import * as THREE from 'three/webgpu';
import { crystalDraws, crystalGrower } from '../../../labs/crystals.js';
import { REFLECTION_CLASSES, assignMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { SHADE_SIZE } from '../gen/LightBake.js';
import { createRng } from '../gen/noise.js';
import { crystalLight } from '../materials/crystalLight.js';

/**
 * Crystals that grew out of a location's ice: few clusters, each of one great crystal with others leaning away from it
 * and small ones crowding round its foot, rooted in the volume itself. Generators ask for clusters where a place needs
 * one (`builder.crystal`); the field adds more at the feet of walls and pillars, off the walkable ground.
 *
 * Shape, growth and the look of the crystal come from the Stone Lab; one draw for each of its seven forms.
 */

/** Ice that is free of rock and snow carries crystals; ceilings do not. */
const MOST_ROCK = 0.2, MOST_SNOW = 0.3, LEAST_UP = -0.15, MOST_UP = 0.9;
/** Metres between two clusters, in which a cluster counts as standing at the foot of a wall, and over a walker's head. */
const APART = 5, FOOT = 1.1, HEADROOM = 2.2;
/** How far off the wall the floor is looked for, and how upright its normal must be. */
const REACH = 0.6, LEVEL = 0.8;
/** Candidates looked at, and how near a cluster that a generator asked for its light is taken from. */
const SAMPLES = 9000;
const DEEP = 0.45;
/** Metres that a root may stand clear of the ice; a crystal further out is left away. */
const MOST_CLEAR = 0.03;

/** Whether level ground lies close below a point just off the wall: a sloping wall is no floor. */
function atFoot(grid, x, y, z) {
  for (let drop = 0; drop <= FOOT; drop += 0.25) {
    if (grid.sample(x, y - drop, z) >= 0) continue;
    const slope = (dx, dy, dz) => grid.sample(x + dx, y - drop + dy, z + dz) - grid.sample(x - dx, y - drop - dy, z - dz);
    const up = slope(0, REACH, 0);
    return up > LEVEL * Math.hypot(slope(REACH, 0, 0), up, slope(0, 0, REACH));
  }
  return false;
}

/** What the light bake says at one vertex of the surface. */
function litAt(baked, vertex) {
  return {
    light: baked.light.slice(vertex * 3, vertex * 3 + 3),
    dir: baked.dir.slice(vertex * 3, vertex * 3 + 3),
    shade: baked.shade.slice(vertex * SHADE_SIZE, vertex * SHADE_SIZE + SHADE_SIZE),
  };
}

function nearestVertex(positions, { x, y, z }) {
  let best = 0, least = Infinity;
  for (let at = 0; at < positions.length; at += 3) {
    const away = (positions[at] - x) ** 2 + (positions[at + 1] - y) ** 2 + (positions[at + 2] - z) ** 2;
    if (away < least) { least = away; best = at / 3; }
  }
  return best;
}

/** Places for the field's own clusters, where a wall or a pillar meets the floor. */
function pickSites({ surface: { positions, normals }, mask, nav, grid, rng, count, taken }) {
  const vertices = positions.length / 3, sites = [];
  const near = ({ x, y, z }) => [...taken, ...sites].some(({ at }) => Math.hypot(at.x - x, at.y - y, at.z - z) < APART);
  for (let sample = 0; sample < SAMPLES && sites.length < count; sample += 1) {
    const vertex = Math.floor(rng() * vertices), p = vertex * 3, m = vertex * 4;
    const up = normals[p + 1];
    if (mask[m] > MOST_ROCK || mask[m + 1] > MOST_SNOW || up < LEAST_UP || up > MOST_UP) continue;
    const at = { x: positions[p], y: positions[p + 1], z: positions[p + 2] };
    const out = { x: normals[p], y: up, z: normals[p + 2] };
    // The crystal needs ice to root in.
    if (grid.sample(at.x - out.x * DEEP, at.y - out.y * DEEP, at.z - out.z * DEEP) > -DEEP * 0.5 || near(at)) continue;
    const floor = nav.surfaceAt(at.x, at.z, at.y + 0.9);
    if (floor !== null && at.y < floor + HEADROOM) continue;
    // Higher up a wall a cluster looks stuck on.
    if (!atFoot(grid, at.x + out.x * REACH, at.y + 0.1, at.z + out.z * REACH)) continue;
    sites.push({ at, out, vertex });
  }
  return sites;
}

/**
 * @param {object} options
 * @param {{ species: string, glow?: number, bounces?: number, clusters: number, size: [number, number], crowd?: number }} options.look
 * @param {{ at: object, main: number, out?: object, girth?: number, rise?: number, crowd?: number }[]} [options.sites] clusters a generator asked for
 * @param {DensityGrid} options.grid the volume that the crystals root in
 * @returns {THREE.Mesh[]}
 */
export function buildLocationCrystalField({ surface, baked, mask, nav, grid, look, sites = [], seed = 101 }) {
  if (surface.positions.length === 0) return [];
  const rng = createRng(seed * 9157 + 43);
  const { species, glow = 1, bounces = 2, clusters = 0, size: [least, most] = [0.7, 1.7], crowd = 0.45 } = look;
  const grow = crystalGrower((x, y, z) => grid.sample(x, y, z));
  const blocks = (root, along, long) => [0.4, 0.7, 1].some((share) => {
    const [x, y, z] = root.map((value, axis) => value + along[axis] * long * share);
    const floor = nav.surfaceAt(x, z, y);
    // Within the blocker of its own set piece a crystal is in nobody's way.
    return floor !== null && y < floor + HEADROOM && nav.standAt(x, z, floor) !== null;
  });

  const asked = sites.map((site) => ({ ...site, vertex: nearestVertex(surface.positions, site.at) }));
  const own = pickSites({ surface, mask, nav, grid, rng, count: clusters, taken: asked });
  const crystals = [], lit = new Map();
  [...asked, ...own].forEach(({ at, out = { x: 0, y: 1, z: 0 }, vertex, main = least + (most - least) * rng() ** 1.6, ...options }, index) => {
    const cluster = grow({ at: [at.x, at.y, at.z], out: [out.x, out.y, out.z], main }, { crowd, ...options, seed: seed * 131 + index * 17 }, blocks);
    const light = litAt(baked, vertex);
    for (const crystal of cluster) {
      // Thin or coarse ice may leave a root nowhere to go.
      if (grid.sample(...crystal.at) > MOST_CLEAR) continue;
      lit.set(crystal, light);
      crystals.push(crystal);
    }
  });
  if (crystals.length === 0) return [];

  return crystalDraws(crystals, { species, glow, bounces, light: crystalLight() }).map(({ crystals: drawn, geometry, material }) => {
    for (const [name, key, width] of [['bakeLight', 'light', 3], ['bakeDir', 'dir', 3], ['bakeShade', 'shade', SHADE_SIZE]]) {
      const values = new Float32Array(drawn.length * width);
      drawn.forEach((crystal, index) => values.set(lit.get(crystal)[key], index * width));
      geometry.setAttribute(name, new THREE.InstancedBufferAttribute(values, width));
    }
    assignMaterialData(material, { roughness: 0.08, reactive: 0.3, reflectionClass: REFLECTION_CLASSES.NONE, bloomBoost: 0.25 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'location-crystals';
    return mesh;
  });
}
