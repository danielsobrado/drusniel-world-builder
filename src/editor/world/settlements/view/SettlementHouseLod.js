const MIN_NEAR_TRIANGLES = 1024;
const MAX_TRIANGLE_RATIO = 0.85;
const ENVELOPE_TOLERANCE_RATIO = 0.025;
const ENVELOPE_TOLERANCE_MIN = 0.12;
const STRUCTURAL_SLOTS = ['stone', 'mortar', 'wood', 'roof', 'recess'];

export function packedTriangleCount(parts) {
  return parts.reduce((sum, part) => sum + (part.index?.length ?? part.attributes.position.array.length / 3) / 3, 0);
}

function bounds(parts, slots) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    if (!slots.includes(part.slot)) continue;
    const positions = part.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = positions[i + axis];
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      }
    }
  }
  return min.every(Number.isFinite) && max.every(Number.isFinite) ? { min, max } : null;
}

function envelopeDelta(a, b) {
  return Math.max(...a.min.map((v, axis) => Math.abs(v - b.min[axis])),
    ...a.max.map((v, axis) => Math.abs(v - b.max[axis])));
}

export function needsHouseLod(near) {
  return packedTriangleCount(near) >= MIN_NEAR_TRIANGLES;
}

/** Reject simplifications that lose structural families, silhouettes or meaningful savings. */
export function evaluateHouseLod(near, candidate) {
  const nearTriangles = packedTriangleCount(near);
  const farTriangles = packedTriangleCount(candidate);
  const reject = (reason) => ({ accepted: false, reason, nearTriangles, farTriangles });
  if (!nearTriangles || !farTriangles || farTriangles > nearTriangles * MAX_TRIANGLE_RATIO) return reject('triangle-savings');
  const nearBounds = bounds(near, STRUCTURAL_SLOTS);
  const farBounds = bounds(candidate, STRUCTURAL_SLOTS);
  if (!nearBounds || !farBounds) return reject('missing-envelope');
  const extent = Math.max(...nearBounds.max.map((v, axis) => v - nearBounds.min[axis]));
  const tolerance = Math.max(ENVELOPE_TOLERANCE_MIN, extent * ENVELOPE_TOLERANCE_RATIO);
  if (envelopeDelta(nearBounds, farBounds) > tolerance) return reject('envelope');
  for (const slot of STRUCTURAL_SLOTS) {
    const original = bounds(near, [slot]);
    if (!original) continue;
    const reduced = bounds(candidate, [slot]);
    if (!reduced || envelopeDelta(original, reduced) > tolerance) return reject('structural-' + slot);
  }
  return { accepted: true, nearTriangles, farTriangles, tolerance };
}
