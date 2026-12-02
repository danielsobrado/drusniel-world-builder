/**
 * Conservative terrain occlusion between two axis-aligned boxes over a heightfield.
 *
 * A target box T is reported hidden from a source box S only when EVERY segment
 * from any point of S to any point of T passes under the terrain somewhere. The
 * proof is interval arithmetic, not sampled rays: where the boxes are disjoint
 * along x (or z), every segment crosses every plane of the gap between them.
 * For a thin slab of that gap, the bounds of the segment's blend weight bound
 * its height and its extent on the other axis. If the highest segment point is
 * below the LOWEST terrain anywhere in that slab, every segment is underground
 * there, and since the camera starts above ground it must have crossed it.
 *
 * The lowest terrain comes from a min-pyramid over vertex heights. The drawn
 * surface interpolates between vertices (at any LOD), so it is never lower than
 * the minimum of the vertices enclosing a region; `margin` widens every query
 * by at least one coarse LOD step to keep that true for coarser meshes.
 *
 * When the whole-box test fails, the larger box is split and every half must
 * be hidden. Running out of subdivision budget answers "visible": an uncertain
 * result is always visible.
 */

/**
 * @typedef {{ minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number }} Box
 */

/** Min-height pyramid over a regular vertex grid in world metres. */
export class MinHeightPyramid {
  /**
   * @param {Float32Array} heights row-major, `width` × `depth` vertex heights
   * @param {number} width vertices along x
   * @param {number} depth vertices along z
   * @param {number} originX world x of vertex (0, 0)
   * @param {number} originZ world z of vertex (0, 0)
   * @param {number} spacing metres between vertices
   */
  constructor(heights, width, depth, originX, originZ, spacing) {
    if (heights.length !== width * depth) throw new RangeError('MinHeightPyramid: heights size mismatch.');
    this.originX = originX;
    this.originZ = originZ;
    this.spacing = spacing;
    this.levels = [{ data: heights, width, depth }];
    let level = this.levels[0];
    while (level.width > 1 || level.depth > 1) {
      const w = Math.ceil(level.width / 2);
      const d = Math.ceil(level.depth / 2);
      const data = new Float32Array(w * d);
      for (let z = 0; z < d; z += 1) {
        for (let x = 0; x < w; x += 1) {
          let min = Infinity;
          for (let dz = 0; dz < 2; dz += 1) {
            const sz = Math.min(level.depth - 1, z * 2 + dz);
            for (let dx = 0; dx < 2; dx += 1) {
              const sx = Math.min(level.width - 1, x * 2 + dx);
              min = Math.min(min, level.data[sz * level.width + sx]);
            }
          }
          data[z * w + x] = min;
        }
      }
      level = { data, width: w, depth: d };
      this.levels.push(level);
    }
  }

  /**
   * Lowest vertex height whose cell could touch the rectangle, or −Infinity when
   * the rectangle leaves the grid (unknown terrain never occludes).
   */
  minIn(minX, maxX, minZ, maxZ) {
    const s = this.spacing;
    const base = this.levels[0];
    const x0 = Math.floor((minX - this.originX) / s);
    const x1 = Math.ceil((maxX - this.originX) / s);
    const z0 = Math.floor((minZ - this.originZ) / s);
    const z1 = Math.ceil((maxZ - this.originZ) / s);
    if (x0 < 0 || z0 < 0 || x1 >= base.width || z1 >= base.depth) return -Infinity;
    const span = Math.max(x1 - x0, z1 - z0, 1);
    const levelIndex = Math.min(this.levels.length - 1, Math.max(0, Math.ceil(Math.log2(span)) - 1));
    const level = this.levels[levelIndex];
    const shift = 2 ** levelIndex;
    let min = Infinity;
    for (let z = Math.floor(z0 / shift); z <= Math.floor(z1 / shift); z += 1) {
      for (let x = Math.floor(x0 / shift); x <= Math.floor(x1 / shift); x += 1) {
        min = Math.min(min, level.data[z * level.width + x]);
      }
    }
    return min;
  }
}

const AXES = [
  { a: 'minX', b: 'maxX', oa: 'minZ', ob: 'maxZ' },
  { a: 'minZ', b: 'maxZ', oa: 'minX', ob: 'maxX' },
];

/**
 * Proof along one ground axis: when the boxes are disjoint along it, every
 * segment crosses every plane of the gap between them. For a slab [c0, c1] of
 * that gap the segment's blend weight w = (c − p) / (q − p) is bounded, which
 * bounds both its height and its extent on the other axis.
 */
function gapHidden(source, target, axis, pyramid, maxSlabs, margin) {
  const flip = source[axis.a] > target[axis.a];
  const s = flip ? mirror(source, axis) : source;
  const t = flip ? mirror(target, axis) : target;
  const gap = t[axis.a] - s[axis.b];
  if (!(gap > 0)) return false;
  const slabs = Math.max(1, Math.min(maxSlabs, Math.ceil(gap / (2 * pyramid.spacing))));
  for (let i = 0; i < slabs; i += 1) {
    const c0 = s[axis.b] + (gap * i) / slabs;
    const c1 = s[axis.b] + (gap * (i + 1)) / slabs;
    const wLo = (c0 - s[axis.b]) / (t[axis.b] - s[axis.b]);
    const wHi = (c1 - s[axis.a]) / (t[axis.a] - s[axis.a]);
    const topY = Math.max(s.maxY + (t.maxY - s.maxY) * wLo, s.maxY + (t.maxY - s.maxY) * wHi);
    const lo = Math.min(s[axis.oa] + (t[axis.oa] - s[axis.oa]) * wLo, s[axis.oa] + (t[axis.oa] - s[axis.oa]) * wHi);
    const hi = Math.max(s[axis.ob] + (t[axis.ob] - s[axis.ob]) * wLo, s[axis.ob] + (t[axis.ob] - s[axis.ob]) * wHi);
    const sign = flip ? -1 : 1;
    const g0 = sign * c0;
    const g1 = sign * c1;
    const ground = axis.a === 'minX'
      ? pyramid.minIn(Math.min(g0, g1) - margin, Math.max(g0, g1) + margin, lo - margin, hi + margin)
      : pyramid.minIn(lo - margin, hi + margin, Math.min(g0, g1) - margin, Math.max(g0, g1) + margin);
    if (topY < ground) return true;
  }
  return false;
}

/** Reflects a box along the axis so the source always lies on the low side. */
function mirror(box, axis) {
  return { ...box, [axis.a]: -box[axis.b], [axis.b]: -box[axis.a] };
}

function splitLarger(source, target) {
  const sSpan = Math.max(source.maxX - source.minX, source.maxZ - source.minZ);
  const tSpan = Math.max(target.maxX - target.minX, target.maxZ - target.minZ);
  const splitSource = sSpan >= tSpan;
  const box = splitSource ? source : target;
  const alongX = box.maxX - box.minX >= box.maxZ - box.minZ;
  const mid = alongX ? (box.minX + box.maxX) / 2 : (box.minZ + box.maxZ) / 2;
  const a = alongX ? { ...box, maxX: mid } : { ...box, maxZ: mid };
  const b = alongX ? { ...box, minX: mid } : { ...box, minZ: mid };
  return splitSource ? [[a, target], [b, target]] : [[source, a], [source, b]];
}

/**
 * @param {Box} source every camera position this answer must hold for
 * @param {Box} target conservative bounds of what is drawn
 * @param {MinHeightPyramid} pyramid
 * @param {{ slabs?: number, margin?: number, maxTests?: number }} [options]
 *   `slabs` caps the planes tested per axis; `margin` widens every ground query
 * @returns {boolean} true only when terrain provably hides all of `target`
 */
export function isTargetTerrainOccluded(source, target, pyramid, options = {}) {
  const slabs = options.slabs ?? 128;
  const margin = options.margin ?? pyramid.spacing;
  let budget = options.maxTests ?? 64;
  const stack = [[source, target]];
  while (stack.length > 0) {
    if (budget <= 0) return false;
    budget -= 1;
    const [s, t] = stack.pop();
    if (AXES.some((axis) => gapHidden(s, t, axis, pyramid, slabs, margin))) continue;
    // A box the camera may stand in, overlapping what it looks at, is never hidden.
    if (s.minX < t.maxX && t.minX < s.maxX && s.minZ < t.maxZ && t.minZ < s.maxZ) return false;
    stack.push(...splitLarger(s, t));
  }
  return true;
}
