export const MAX_BOXES = 48;
const MIN_SPAN = 0.018;
const MIN_AREA = 0.06;

function area([l, r, b, f, low, high]) {
  return Math.max((r - l) * (f - b), (high - low) * Math.max(r - l, f - b));
}

// Preserve openings by keeping each coplanar divider face separate.
function faces({ positions, indices }, floor) {
  const unique = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const box = [];
    for (const axis of [0, 2, 1]) {
      const offset = axis === 1 ? floor : 0;
      const lo = Math.min(positions[a + axis], positions[b + axis], positions[c + axis]) - offset;
      const hi = Math.max(positions[a + axis], positions[b + axis], positions[c + axis]) - offset;
      box.push(lo, Math.max(lo + MIN_SPAN, hi));
    }
    unique.set(box.join(), box);
  }
  return [...unique.values()];
}

export function bakeVisibility({ pieces, wing }, { divider, transportBoxes }, floor) {
  const walls = wing ? [[...wing.slice(0, 4), 0, wing[4]]] : divider ? faces(divider, floor) : [];
  if (walls.length > MAX_BOXES) return null;
  const props = [];
  for (const { solid } of pieces) {
    if (!solid) continue;
    const [left, right, back, front, height] = solid;
    let covered = false;
    for (const [l, r, b, f, low, high] of transportBoxes ?? []) {
      const x = (l + r) / 2, z = (b + f) / 2;
      if (x < left || x > right || z < back || z > front || high - floor > height + 0.15
        || l < left - 0.15 || r > right + 0.15 || b < back - 0.15 || f > front + 0.15) continue;
      const box = [l, r, b, f, low - floor, high - floor];
      if (area(box) < MIN_AREA || Math.min(r - l, f - b, high - low) < MIN_SPAN) continue;
      props.push(box);
      covered ||= high - floor >= height * 0.75;
    }
    if (!covered) props.push([left, right, back, front, 0, height]);
  }
  props.sort((a, b) => area(b) - area(a));
  const boxes = walls.concat(props.slice(0, MAX_BOXES - walls.length));
  const packed = new Float32Array(2 + boxes.length * 6);
  packed.set([walls.length, boxes.length]);
  boxes.forEach(([l, r, b, f, low, high], i) => packed.set([l, low, b, r, high, f], 2 + i * 6));
  return packed;
}
