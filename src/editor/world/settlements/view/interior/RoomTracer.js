const LEAF = 4;
const BINS = 12;
const EPSILON = 1e-9;
const FAR = Infinity;

function reset(box) {
  box[0] = box[1] = box[2] = Infinity;
  box[3] = box[4] = box[5] = -Infinity;
  return box;
}

function grow(box, bounds, at, base = 0) {
  box[base] = Math.min(box[base], bounds[at]);
  box[base + 1] = Math.min(box[base + 1], bounds[at + 1]);
  box[base + 2] = Math.min(box[base + 2], bounds[at + 2]);
  box[base + 3] = Math.max(box[base + 3], bounds[at + 3]);
  box[base + 4] = Math.max(box[base + 4], bounds[at + 4]);
  box[base + 5] = Math.max(box[base + 5], bounds[at + 5]);
}

function halfArea(box) {
  const x = box[3] - box[0], y = box[4] - box[1], z = box[5] - box[2];
  return x < 0 ? 0 : x * y + y * z + z * x;
}

/**
 * Nearest hit against a room's own triangles, for light baked in a worker. A flat
 * bounding volume tree without allocation per ray. The last hit is left in
 * `distance`, `triangle` and the weights `u`, `v` of its second and third corner.
 */
export class RoomTracer {
  constructor(positions, indices) {
    const count = indices.length / 3;
    this.order = new Uint32Array(count);
    for (let i = 0; i < count; i++) this.order[i] = i;
    this.bounds = new Float32Array(Math.max(1, count * 2) * 6);
    /** Per node: first triangle and count for a leaf, or the second child and zero. The first child follows its parent. */
    this.links = new Uint32Array(Math.max(1, count * 2) * 2);
    this.nodes = 0;
    this.bins = new Float64Array(BINS * 6);
    this.counts = new Uint32Array(BINS);
    this.after = new Float64Array(BINS);
    this.scratch = new Float64Array(6);
    const boxes = new Float32Array(count * 6);
    for (let t = 0; t < count; t++) for (let axis = 0; axis < 3; axis++) {
      const a = positions[indices[t * 3] * 3 + axis], b = positions[indices[t * 3 + 1] * 3 + axis], c = positions[indices[t * 3 + 2] * 3 + axis];
      // Single precision rounds either way. Widen so a flat box still holds its triangles.
      boxes[t * 6 + axis] = Math.min(a, b, c) - 1e-4;
      boxes[t * 6 + 3 + axis] = Math.max(a, b, c) + 1e-4;
    }
    if (count) this.build(boxes, 0, count);
    // Corner and edges of each triangle in leaf order, so a leaf reads one run of memory.
    this.faces = new Float64Array(count * 9);
    for (let i = 0; i < count; i++) for (let axis = 0; axis < 3; axis++) {
      const t = this.order[i] * 3, corner = positions[indices[t] * 3 + axis];
      this.faces[i * 9 + axis] = corner;
      this.faces[i * 9 + 3 + axis] = positions[indices[t + 1] * 3 + axis] - corner;
      this.faces[i * 9 + 6 + axis] = positions[indices[t + 2] * 3 + axis] - corner;
    }
    this.stack = new Uint32Array(128);
    this.entries = new Float64Array(128);
  }

  build(boxes, start, end) {
    const { bounds, links, order } = this;
    const node = this.nodes++;
    const box = reset(this.scratch);
    for (let i = start; i < end; i++) grow(box, boxes, order[i] * 6);
    bounds.set(box, node * 6);
    const split = end - start > LEAF ? this.split(boxes, start, end) : 0;
    if (!split) {
      links[node * 2] = start;
      links[node * 2 + 1] = end - start;
      return;
    }
    this.build(boxes, start, split);
    links[node * 2] = this.nodes;
    this.build(boxes, split, end);
  }

  /** Order the triangles so the cheapest of a few planes by surface area divides them, and return where. */
  split(boxes, start, end) {
    const { order } = this;
    const centre = (t, axis) => boxes[t * 6 + axis] + boxes[t * 6 + 3 + axis];
    let best = Infinity, bestAxis = -1, bestBin = 0, bestLow = 0, bestScale = 0;
    for (let axis = 0; axis < 3; axis++) {
      let low = Infinity, high = -Infinity;
      for (let i = start; i < end; i++) {
        const value = centre(order[i], axis);
        if (value < low) low = value;
        if (value > high) high = value;
      }
      if (high - low < 1e-6) continue;
      const scale = BINS / (high - low) * (1 - 1e-6);
      const { bins, counts, after } = this;
      counts.fill(0);
      for (let i = 0; i < BINS * 6; i += 6) {
        bins[i] = bins[i + 1] = bins[i + 2] = Infinity;
        bins[i + 3] = bins[i + 4] = bins[i + 5] = -Infinity;
      }
      for (let i = start; i < end; i++) {
        const bin = Math.floor((centre(order[i], axis) - low) * scale);
        counts[bin]++;
        grow(bins, boxes, order[i] * 6, bin * 6);
      }
      const right = reset(this.scratch);
      for (let bin = BINS - 1, total = 0; bin > 0; bin--) {
        grow(right, bins, bin * 6);
        total += counts[bin];
        after[bin] = halfArea(right) * total;
      }
      const left = reset(this.scratch);
      for (let bin = 0, total = 0; bin < BINS - 1; bin++) {
        grow(left, bins, bin * 6);
        total += counts[bin];
        const cost = halfArea(left) * total + after[bin + 1];
        if (total && total < end - start && cost < best) {
          [best, bestAxis, bestBin, bestLow, bestScale] = [cost, axis, bin, low, scale];
        }
      }
    }
    if (bestAxis < 0) return 0;
    let middle = start;
    for (let i = start; i < end; i++) {
      if (Math.floor((centre(order[i], bestAxis) - bestLow) * bestScale) > bestBin) continue;
      const swap = order[i];
      order[i] = order[middle];
      order[middle++] = swap;
    }
    return middle;
  }

  /**
   * @param {number} limit ignore anything from this multiple of the direction on
   * @param {boolean} any stop at the first hit, for callers that only ask whether the way is clear
   * @returns {boolean} whether anything lies along the ray
   */
  cast(ox, oy, oz, dx, dy, dz, limit = FAR, any = false) {
    const { bounds, links, faces, stack, entries } = this;
    let nearest = limit, hit = -1, hitU = 0, hitV = 0;
    const ix = 1 / (dx || EPSILON), iy = 1 / (dy || EPSILON), iz = 1 / (dz || EPSILON);
    // Which side of a box the ray meets first on each axis. Reuse these offsets across the tree.
    const x0 = ix < 0 ? 3 : 0, y0 = iy < 0 ? 4 : 1, z0 = iz < 0 ? 5 : 2;
    let depth = 0;
    if (this.nodes) {
      stack[0] = 0;
      entries[0] = 0;
      depth = 1;
    }
    while (depth) {
      depth -= 1;
      if (entries[depth] >= nearest) continue;
      const node = stack[depth], link = links[node * 2], count = links[node * 2 + 1];
      if (!count) {
        const one = (node + 1) * 6, two = link * 6;
        const first = entry(bounds, one, ox, oy, oz, ix, iy, iz, x0, y0, z0);
        const second = entry(bounds, two, ox, oy, oz, ix, iy, iz, x0, y0, z0);
        const swap = first < second;
        const far = swap ? second : first, near = swap ? first : second;
        if (far < nearest) {
          stack[depth] = swap ? link : node + 1;
          entries[depth++] = far;
        }
        if (near < nearest) {
          stack[depth] = swap ? node + 1 : link;
          entries[depth++] = near;
        }
        continue;
      }
      for (let i = link; i < link + count; i++) {
        const f = i * 9;
        const e1x = faces[f + 3], e1y = faces[f + 4], e1z = faces[f + 5];
        const e2x = faces[f + 6], e2y = faces[f + 7], e2z = faces[f + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const determinant = e1x * px + e1y * py + e1z * pz;
        if (determinant < 1e-12 && determinant > -1e-12) continue;
        const inverse = 1 / determinant;
        const sx = ox - faces[f], sy = oy - faces[f + 1], sz = oz - faces[f + 2];
        const u = (sx * px + sy * py + sz * pz) * inverse;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inverse;
        if (v < 0 || u + v > 1) continue;
        const distance = (e2x * qx + e2y * qy + e2z * qz) * inverse;
        if (distance <= 1e-4 || distance >= nearest) continue;
        nearest = distance;
        hit = i;
        hitU = u;
        hitV = v;
        if (any) depth = 0;
      }
    }
    this.distance = nearest;
    if (hit < 0) return false;
    this.triangle = this.order[hit];
    this.u = hitU;
    this.v = hitV;
    return true;
  }
}

// Combine independent slab comparisons with one branch per rejection stage.
function entry(bounds, i, ox, oy, oz, ix, iy, iz, x0, y0, z0) {
  const x = (bounds[i + x0] - ox) * ix, endX = (bounds[i + 3 - x0] - ox) * ix;
  const y = (bounds[i + y0] - oy) * iy, endY = (bounds[i + 5 - y0] - oy) * iy;
  if ((x > endY) | (y > endX) | (endX < 0) | (endY < 0)) return FAR;
  const z = (bounds[i + z0] - oz) * iz, endZ = (bounds[i + 7 - z0] - oz) * iz;
  if ((z > endX) | (z > endY) | (x > endZ) | (y > endZ) | (endZ < 0)) return FAR;
  return Math.max(x, y, z, 0);
}
