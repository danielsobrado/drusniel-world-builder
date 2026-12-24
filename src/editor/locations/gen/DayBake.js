import * as THREE from 'three/webgpu';
import { createBounceFieldSteps, gatherBounceLightSteps } from './IndirectBounce.js';

/**
 * Daylight for a place under the sky whose hour changes.
 *
 * `LightBake` writes light that never changes. Here the sun's colour, strength and direction stay live and only what
 * the rock decides is baked: how much of the sun each vertex sees from each of a few places it passes (`suns`), how
 * much of the open sky, and how much sunlight comes back off the walls. The shader weighs the suns by how near the real
 * one stands to each (`LocationDaylight`), so shadows move with the hour and cost no shadow map.
 */

/** Places of the sun a vertex remembers; each is one byte. */
export const DAY_SUNS = 8;
/** Bytes to a vertex: the suns, then the sky and the bounce (both as square roots), and two spare to align it. */
export const DAY_SIZE = 12;
/** The most skylight that can be written, in shares of the open sky: the foot of a well is brighter than a street. */
export const DAY_RANGE = 8;
const SKY = 0, BOUNCE = 1;
/** Optical depth past which light through the rock is not worth following. */
const OPAQUE = 7;
/** How far light wraps round stone. */
const WRAP = 0.12;
/** Faces turned this far from the sun see none of it, whatever their bumps do. */
const TURNED_AWAY = -0.35;
const LUMA = [0.3, 0.5, 0.2];

const luminance = (tint, intensity) => {
  const { r, g, b } = new THREE.Color(tint);
  return (r * LUMA[0] + g * LUMA[1] + b * LUMA[2]) * intensity;
};

/** Unit vector toward a body, in the world sky's convention: azimuth 0 looks down -z, 90 down +x. */
export function skyDirection(elevation, azimuth) {
  const e = THREE.MathUtils.degToRad(elevation), a = THREE.MathUtils.degToRad(azimuth);
  return [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)];
}

/** What a place's light is at noon, and where its sun is baked from. */
export class DayLights {
  /**
   * @param {{ suns: number[][], bounceCell: number, noon: { sun: object, skylight: object }, directions: number[][], gain: number }} options
   *   `suns` as `[elevation, azimuth]`; `directions` the sky is sampled from; `gain` the profile's `bakeGain`
   */
  constructor({ suns, bounceCell, noon: { sun, skylight }, directions, gain }) {
    if (suns.length !== DAY_SUNS) throw new Error(`A daylight profile needs ${DAY_SUNS} suns, not ${suns.length}.`);
    this.suns = suns.map(([elevation, azimuth]) => skyDirection(elevation, azimuth));
    this.sky = directions.map((direction) => { const length = Math.hypot(...direction); return direction.map((axis) => axis / length); });
    this.wells = [];
    this.bounceCell = bounceCell;
    this.skylight = luminance(skylight.color, skylight.intensity);
    /** What one unit of baked sun and sky comes to at noon, for the bounce. */
    this.strength = { sun: luminance(sun.color, sun.intensity) * gain, sky: this.skylight * gain };
  }

  /** Daylight that a generator puts under an opening; it follows the sky's. */
  well(at, tint, intensity, range) {
    this.wells.push({ x: at.x, y: at.y, z: at.z, share: luminance(tint, intensity) / this.skylight, range });
  }
}

export class DayBake {
  #field = null;

  /**
   * @param {{ grid: import('./DensityGrid.js').DensityGrid, air?: import('./AirReach.js').AirReach, pool?: ?import('./BouncePool.js').BouncePool, lights: DayLights, absorption: number, bounce: ?object }} options
   *   `absorption` of the rock per metre; `bounce` the lighting profile's `indirectBounce`
   */
  constructor({ grid, air = grid, pool = null, lights, absorption, bounce }) {
    Object.assign(this, { grid, air, pool, lights, absorption, bounce });
    /** How much sunlit ground each sun makes beside the average one: its share of the bounce. */
    this.bounceShares = new Array(DAY_SUNS).fill(1);
  }

  /** Share of a parallel light that reaches a point, 0..1. */
  #through(x, y, z, ux, uy, uz, distance, start) {
    const { grid, air, absorption } = this, step = grid.voxel;
    // Over the box there is only air.
    const reach = uy > 0 ? Math.min(distance, (grid.min.y + grid.ny * step - y) / uy) : distance;
    let solid = 0;
    for (let t = start; t < reach;) {
      const clear = air.airCells(x + ux * t, y + uy * t, z + uz * t);
      if (clear > 0) {
        t += step * clear;
        continue;
      }
      solid += step;
      if (solid * absorption > OPAQUE) return 0;
      t += step;
    }
    return Math.exp(-solid * absorption);
  }

  *#trace(positions, normals) {
    const { suns, sky, wells } = this.lights, step = this.grid.voxel, count = positions.length / 3;
    const sun = new Float32Array(count * DAY_SUNS), open = new Float32Array(count);
    for (let v = 0; v < count; v += 1) {
      if (v % 16 === 0) yield;
      const nx = normals[v * 3], ny = normals[v * 3 + 1], nz = normals[v * 3 + 2];
      const x = positions[v * 3] + nx * step * 0.8, y = positions[v * 3 + 1] + ny * step * 0.8, z = positions[v * 3 + 2] + nz * step * 0.8;
      const start = ((v * 0.61803398875) % 1) * step;
      for (let index = 0; index < DAY_SUNS; index += 1) {
        const [ux, uy, uz] = suns[index];
        if (nx * ux + ny * uy + nz * uz > TURNED_AWAY) sun[v * DAY_SUNS + index] = this.#through(x, y, z, ux, uy, uz, Infinity, start);
      }
      for (const [ux, uy, uz] of sky) {
        const lit = (nx * ux + ny * uy + nz * uz + WRAP) / (1 + WRAP);
        if (lit > 0) open[v] += lit / sky.length * this.#through(x, y, z, ux, uy, uz, Infinity, start);
      }
      for (const well of wells) {
        const dx = well.x - x, dy = well.y - y, dz = well.z - z, distance = Math.max(1e-4, Math.hypot(dx, dy, dz));
        if (distance >= well.range) continue;
        const ux = dx / distance, uy = dy / distance, uz = dz / distance;
        const lit = (nx * ux + ny * uy + nz * uz + WRAP) / (1 + WRAP), fade = 1 - (distance / well.range) ** 2;
        if (lit > 0) open[v] += well.share * lit * fade * fade * this.#through(x, y, z, ux, uy, uz, distance, start);
      }
    }
    return { sun, open };
  }

  /** Bakes the rock itself, from whose lit faces everything else is bounced on. */
  *terrain(positions, normals, shade, smooth) {
    const traced = yield* this.#trace(positions, normals), { suns, strength } = this.lights, count = positions.length / 3;
    yield* smooth(traced.sun, DAY_SUNS);
    yield* smooth(traced.open, 1);
    if (this.bounce?.strength > 0) {
      // Red carries the sky and green the average sun, so that one field serves every hour.
      const direct = new Float32Array(count * 3), lit = new Array(DAY_SUNS).fill(0);
      for (let v = 0; v < count; v += 1) {
        let sum = 0;
        for (let index = 0; index < DAY_SUNS; index += 1) {
          const [x, y, z] = suns[index], face = traced.sun[v * DAY_SUNS + index] * Math.max(0, normals[v * 3] * x + normals[v * 3 + 1] * y + normals[v * 3 + 2] * z);
          lit[index] += face;
          sum += face;
        }
        direct[v * 3] = traced.open[v] * strength.sky;
        direct[v * 3 + 1] = sum / DAY_SUNS * strength.sun;
      }
      const mean = lit.reduce((sum, value) => sum + value, 0) / DAY_SUNS;
      if (mean > 0) this.bounceShares = lit.map((value) => value / mean);
      this.#field = yield* createBounceFieldSteps({ grid: this.grid, air: this.air, positions, normals, directLight: direct, ...this.bounce });
    }
    return yield* this.#finish(traced, positions, normals, shade);
  }

  /** Bakes anything else; the terrain has to come first. */
  *vertices(positions, normals, shade) {
    return yield* this.#finish(yield* this.#trace(positions, normals), positions, normals, shade);
  }

  *#finish({ sun, open }, positions, normals, { array: shade, size: shadeSize }) {
    const count = positions.length / 3, bounced = new Float32Array(count * 3), { strength } = this.lights;
    if (this.#field) {
      yield* gatherBounceLightSteps(this.#field, {
        positions, normals, light: bounced, dir: new Float32Array(count * 3), shade, shadeSize, strength: this.bounce.strength, wrap: this.bounce.wrap, pool: this.pool,
      });
    }
    const bytes = new Uint8Array(count * DAY_SIZE), root = (value) => Math.round(Math.sqrt(Math.min(1, value / DAY_RANGE)) * 255);
    for (let v = 0; v < count; v += 1) {
      const at = v * DAY_SIZE;
      for (let index = 0; index < DAY_SUNS; index += 1) bytes[at + index] = Math.round(sun[v * DAY_SUNS + index] * 255);
      bytes[at + DAY_SUNS + SKY] = root(open[v] + bounced[v * 3] / strength.sky);
      bytes[at + DAY_SUNS + BOUNCE] = root(bounced[v * 3 + 1] / strength.sun);
    }
    return bytes;
  }
}

/** One vertex of a day bake as numbers. */
export function readDay(bytes, vertex) {
  const at = vertex * DAY_SIZE, share = (offset) => (bytes[at + DAY_SUNS + offset] / 255) ** 2 * DAY_RANGE;
  return { suns: Array.from({ length: DAY_SUNS }, (_, index) => bytes[at + index] / 255), sky: share(SKY), bounce: share(BOUNCE) };
}

/**
 * Gives a baked geometry its daylight. The lamp bake goes into one buffer with it: a timber prop already fills the
 * eight vertex buffers WebGPU promises.
 */
export function setDayAttributes(geometry, bytes) {
  const baked = ['bakeLight', 'bakeDir', 'bakeShade'].map((name) => [name, geometry.getAttribute(name)]);
  const stride = baked.reduce((sum, [, { itemSize }]) => sum + itemSize, 0), { count } = geometry.getAttribute('position');
  const packed = new THREE.InterleavedBuffer(new Float32Array(count * stride), stride);
  let offset = 0;
  for (const [name, { array, itemSize }] of baked) {
    for (let v = 0; v < count; v += 1) for (let c = 0; c < itemSize; c += 1) packed.array[v * stride + offset + c] = array[v * itemSize + c];
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(packed, itemSize, offset));
    offset += itemSize;
  }
  const day = new THREE.InterleavedBuffer(bytes, DAY_SIZE);
  for (const [index, name] of ['daySunA', 'daySunB', 'daySky'].entries()) geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(day, 4, index * 4, true));
}
