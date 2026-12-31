import { RoomTracer } from './RoomTracer.js';

/** Warm red, green and blue, then the weights of the door, left and right openings (InteriorBuilder.lightAt). */
const CHANNELS = 6;
const PATCH_PAGE = 512;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const LUMA = [0.2126, 0.7152, 0.0722];
const OFFSET = 0.01;
/** Cells either way of the middle of a room that a patch key tells apart. */
const REACH = 1024;

/** One number for a cell of space and a coarse direction. It stays exact: three times 11 bits, then 125 directions. */
function patchKey(point, n, size) {
  let key = 0;
  for (let axis = 0; axis < 3; axis++) key = key * REACH * 2 + Math.round(point[axis] / size) + REACH;
  for (let axis = 0; axis < 3; axis++) key = key * 5 + Math.round(n[axis] * 2) + 2;
  return key;
}

/** A patch that sees mostly the inside of other pieces is buried in them. */
const BURIED = 0.5;

/** Directions around +z, as dense as the cosine: each carries the same share of the light. */
function cosineDirections(count) {
  return Float64Array.from({ length: count * 3 }, (_, i) => {
    const ray = Math.floor(i / 3), share = (ray + 0.5) / count;
    const radius = Math.sqrt(share), turn = ray * GOLDEN;
    return i % 3 === 0 ? radius * Math.cos(turn) : i % 3 === 1 ? radius * Math.sin(turn) : Math.sqrt(1 - share);
  });
}

export function validateBounce({ patch, rays, reflectance, contact, dense, cacheBytes = 0, diskBytes = 0 }) {
  const share = value => Number.isFinite(value) && value >= 0 && value <= 1;
  if (!(Number.isFinite(patch) && patch > 0) || !(Number.isInteger(rays) && rays > 0)
    || (contact?.wall && !(share(contact.wall.strength) && Number.isFinite(contact.wall.reach) && contact.wall.reach >= OFFSET
      && Number.isFinite(contact.wall.spacing) && contact.wall.spacing >= contact.wall.reach))
    || (contact?.small && !(share(contact.small.darkening) && Number.isSafeInteger(contact.small.extraVertices)
      && contact.small.extraVertices >= 0 && Number.isFinite(contact.small.baseTolerance)
      && contact.small.baseTolerance > 0 && contact.small.radius > contact.small.baseTolerance && Number.isFinite(contact.small.radius)
      && Number.isFinite(contact.small.footSpacing) && contact.small.footSpacing >= contact.small.spacing
      && Number.isFinite(contact.small.spacing) && contact.small.spacing >= OFFSET && contact.small.spacing <= contact.small.radius))
    || (dense && !(Number.isSafeInteger(dense.vertices) && dense.vertices > 0 && Number.isSafeInteger(dense.rays) && dense.rays > 0))
    || !Number.isSafeInteger(cacheBytes) || cacheBytes < 0
    || !Number.isSafeInteger(diskBytes) || diskBytes < 0
    || (contact && (!share(contact.strength) || !Number.isFinite(contact.reach) || contact.reach <= 0
      || (contact.spacing !== undefined && !(Number.isFinite(contact.spacing) && contact.spacing >= OFFSET))))
    || !Object.values(reflectance).every(share)) throw new Error('Invalid interior bounce settings');
}

/**
 * One diffuse bounce of a room's own light. Light leaves a surface as reflectance
 * times what falls on it, the product the room material draws, so a receiver gets the
 * cosine-weighted mean of what it sees. Its own colour is applied once, by that material.
 */
export class RoomBounce {
  /**
   * @param {import('./RoomSurfaces.js').RoomSurfaces} surfaces
   * @param {(point: number[], n: number[]) => number[]} lightAt direct light, in a scratch array
   */
  constructor({ positions, normals, reflectance, indices }, lightAt, { patch, rays, contact, dense, splitFire, landmark, coloured = false }, partition = null, tracer = null) {
    if (dense && positions.length / 3 >= dense.vertices) rays = Math.min(rays, dense.rays);
    this.partition = partition;
    this.contact = contact;
    this.landmark = landmark && positions.length / 3 <= landmark.maxVertices ? landmark : null;
    this.splitFire = splitFire;
    this.channels = this.landmark || coloured ? 12 : splitFire ? 9 : CHANNELS;
    this.visibility = 1;
    Object.assign(this, { positions, normals, reflectance, indices, lightAt, patch, rays });
    this.tracer = tracer ?? new RoomTracer(positions, indices);
    if (this.landmark && landmark.secondaryGain) {
      this.secondary = new RoomBounce({ positions, normals, reflectance, indices }, lightAt,
        { patch: landmark.secondaryPatch, rays: landmark.secondaryRays, splitFire, coloured: true }, partition, this.tracer);
    }
    this.directions = cosineDirections(rays);
    this.patches = new Map();
    /** Light leaving each vertex, worked out when a ray first lands beside it. */
    this.leaving = new Float32Array(positions.length / 3 * this.channels);
    this.known = new Uint8Array(positions.length / 3);
    this.point = [0, 0, 0];
    this.normal = [0, 0, 0];
  }

  /** Bounced light at a frame point, shared by everything on the same patch of surface. Do not modify it. */
  at(point, n, fine = false) {
    const patch = fine ? this.contact?.spacing ?? this.patch : this.patch;
    const key = patchKey(point, n, patch) * 2 + (fine ? 1 : 0);
    const x = point[0] + n[0] * OFFSET, y = point[1] + n[1] * OFFSET, z = point[2] + n[2] * OFFSET;
    const sample = this.patches.get(key);
    // Opposite sides of a door can round to the same patch, even on a continuous floor.
    if (sample && ((sample.x === x && sample.y === y && sample.z === z)
      || !this.tracer.cast(x, y, z, sample.x - x, sample.y - y, sample.z - z, 1, true))) {
      this.visibility = sample.visibility;
      return sample.light;
    }
    const light = this.gather(point, n);
    this.patches.set(key, { x, y, z, light, visibility: this.visibility });
    return light;
  }

  gather(point, n) {
    // A dense room can gather thousands of patches. Share backing storage without reusing live results.
    if (!this.page || this.offset === this.page.length) {
      this.page = new Float64Array(PATCH_PAGE * this.channels);
      this.offset = 0;
    }
    const light = this.page.subarray(this.offset, this.offset + this.channels);
    this.offset += this.channels;
    const { directions, rays, tracer, indices, normals } = this;
    const [nx, ny, nz] = n;
    // A frame around the normal without a branch on its direction (Duff et al., 2017).
    const sign = nz >= 0 ? 1 : -1, a = -1 / (sign + nz), b = nx * ny * a;
    const ox = point[0] + nx * OFFSET, oy = point[1] + ny * OFFSET, oz = point[2] + nz * OFFSET;
    let seen = rays, proximity = 0;
    for (let i = 0; i < directions.length; i += 3) {
      const x = directions[i], y = directions[i + 1], z = directions[i + 2];
      const dx = x * (1 + sign * nx * nx * a) + y * b + z * nx;
      const dy = x * sign * b + y * (sign + ny * ny * a) + z * ny;
      const dz = -x * sign * nx - y * ny + z * nz;
      if (!tracer.cast(ox, oy, oz, dx, dy, dz)) continue;
      const corner = indices[tracer.triangle * 3] * 3;
      // Thin layers can face away from the receiver. They still occlude the gap.
      if (this.contact && tracer.distance < this.contact.reach) {
        proximity += 1 - tracer.distance / this.contact.reach;
      }
      // Only a front face can return light.
      if (normals[corner] * dx + normals[corner + 1] * dy + normals[corner + 2] * dz > 0) seen -= 1;
      else {
        this.collect(light, ox, oy, oz);
      }
    }
    this.visibility = this.contact ? 1 - this.contact.strength * proximity / rays : 1;
    this.confidence = seen < rays * BURIED ? 0 : seen / rays;
    if (seen < rays * BURIED) seen = rays;
    for (let channel = 0; channel < this.channels; channel++) light[channel] /= seen;
    return light;
  }

  /** Add what the tracer's last hit sends back. */
  collect(light, x, y, z) {
    const { tracer: { triangle, u, v }, indices, leaving } = this;
    for (let corner = 0; corner < 3; corner++) {
      const vertex = indices[triangle * 3 + corner];
      // A floor triangle may straddle a partition. Drop corners hidden from the receiver.
      if (this.partition) {
        const i = vertex * 3, p = this.positions;
        if (this.partition.cast(x, y, z, p[i] - x, p[i + 1] - y, p[i + 2] - z, 1, true)) continue;
      }
      if (!this.known[vertex]) this.illuminate(vertex);
      const weight = corner === 0 ? 1 - (u + v) : corner === 1 ? u : v;
      for (let channel = 0; channel < this.channels; channel++) light[channel] += leaving[vertex * this.channels + channel] * weight;
    }
  }

  illuminate(vertex) {
    const { positions, normals, reflectance, leaving, point, normal } = this;
    for (let axis = 0; axis < 3; axis++) {
      point[axis] = positions[vertex * 3 + axis];
      normal[axis] = normals[vertex * 3 + axis];
    }
    // Both levels share the BVH. collect() snapshots hit coordinates before nested casts.
    const extra = this.secondary?.at(point, normal);
    const gain = this.landmark?.secondaryGain ?? 0;
    const light = this.lightAt(point, normal);
    const sky = light[3] + light[4] + light[5];
    const start = vertex * this.channels;
    let grey = 0;
    for (let axis = 0; axis < 3; axis++) {
      const share = reflectance[vertex * 3 + axis];
      leaving[start + axis] = (light[axis] + (extra ? extra[axis] * gain : 0)) * share;
      if (this.splitFire) leaving[start + 6 + axis] = (light[6 + axis] + (extra ? extra[6 + axis] * gain : 0)) * share;
      if (this.channels === 12) leaving[start + 9 + axis] = (sky + (extra ? extra[9 + axis] * gain : 0)) * share;
      grey += share * LUMA[axis];
    }
    for (let opening = 3; opening < CHANNELS; opening++) {
      leaving[start + opening] = (light[opening] + (extra ? extra[opening] * gain : 0)) * grey;
    }
    this.known[vertex] = 1;
  }
}
