const LEAF = 4;
const BINS = 12;
const EPSILON = 1e-9;
const FAR = Infinity;

const emptyBox = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

function grow(box, bounds, at) {
  for (let axis = 0; axis < 3; axis++) {
    if (bounds[at + axis] < box[axis]) box[axis] = bounds[at + axis];
    if (bounds[at + 3 + axis] > box[3 + axis]) box[3 + axis] = bounds[at + 3 + axis];
  }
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
    this.order = Uint32Array.from({ length: count }, (_, i) => i);
    this.bounds = new Float32Array(Math.max(1, count * 2) * 6);
    /** Per node: first triangle and count for a leaf, or the second child and zero. The first child follows its parent. */
    this.links = new Uint32Array(Math.max(1, count * 2) * 2);
    this.nodes = 0;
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
    const box = emptyBox();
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
      const bins = Array.from({ length: BINS }, emptyBox), counts = new Array(BINS).fill(0);
      for (let i = start; i < end; i++) {
        const bin = Math.floor((centre(order[i], axis) - low) * scale);
        counts[bin]++;
        grow(bins[bin], boxes, order[i] * 6);
      }
      const after = new Array(BINS).fill(0);
      const right = emptyBox();
      for (let bin = BINS - 1, total = 0; bin > 0; bin--) {
        grow(right, bins[bin], 0);
        total += counts[bin];
        after[bin] = halfArea(right) * total;
      }
      const left = emptyBox();
      for (let bin = 0, total = 0; bin < BINS - 1; bin++) {
        grow(left, bins[bin], 0);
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

  /** @returns {boolean} whether anything lies along the ray */
  cast(ox, oy, oz, dx, dy, dz, limit = FAR) {
    const { bounds, links, faces, stack, entries } = this;
    let nearest = limit, hit = -1, hitU = 0, hitV = 0;
    const ix = 1 / (dx || EPSILON), iy = 1 / (dy || EPSILON), iz = 1 / (dz || EPSILON);
    /** Distance at which the ray enters a node's box, or FAR. */
    const enter = node => {
      const box = node * 6;
      const ax = (bounds[box] - ox) * ix, bx = (bounds[box + 3] - ox) * ix;
      const ay = (bounds[box + 1] - oy) * iy, by = (bounds[box + 4] - oy) * iy;
      const az = (bounds[box + 2] - oz) * iz, bz = (bounds[box + 5] - oz) * iz;
      const near = Math.max(ax < bx ? ax : bx, ay < by ? ay : by, az < bz ? az : bz, 0);
      const far = Math.min(ax > bx ? ax : bx, ay > by ? ay : by, az > bz ? az : bz);
      return near <= far ? near : FAR;
    };
    let depth = 0;
    if (this.nodes && enter(0) < FAR) {
      stack[0] = 0;
      entries[0] = 0;
      depth = 1;
    }
    while (depth) {
      depth -= 1;
      if (entries[depth] >= nearest) continue;
      const node = stack[depth], link = links[node * 2], count = links[node * 2 + 1];
      if (!count) {
        const first = enter(node + 1), second = enter(link);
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
