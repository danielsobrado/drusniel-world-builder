import { frame } from '../config/FrameArchitecture.js';

const solid = new Set(['stone', 'mortar', 'roof', 'wood']);

/** Keep whole triangles only. A footprint or a fitted rectangle could close an opening. */
export function solidFaces(part) {
  if (!solid.has(part.slot)) return null;
  const positions = part.attributes.position.array, index = part.index;
  const count = index?.length ?? positions.length / 3;
  const { minArea, facesPerPart } = frame.street;
  const faces = [];
  let threshold = 4 * minArea * minArea;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = 3 * (index ? index[i] : i), b = 3 * (index ? index[i + 1] : i + 1), c = 3 * (index ? index[i + 2] : i + 2);
    const x = positions[b] - positions[a], y = positions[b + 1] - positions[a + 1], z = positions[b + 2] - positions[a + 2];
    const u = positions[c] - positions[a], v = positions[c + 1] - positions[a + 1], w = positions[c + 2] - positions[a + 2];
    const area = (y * w - z * v) ** 2 + (z * u - x * w) ** 2 + (x * v - y * u) ** 2;
    if (!(area > threshold)) continue;
    faces.push({ area, a, b, c });
    faces.sort((left, right) => right.area - left.area);
    if (faces.length >= facesPerPart) {
      faces.length = facesPerPart;
      threshold = faces.at(-1).area;
    }
  }
  return faces.map(({ a, b, c }) => [a, b, c].flatMap(i => [positions[i], positions[i + 1], positions[i + 2]]));
}
