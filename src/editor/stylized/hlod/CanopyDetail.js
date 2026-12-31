// Use the published stand vertices for both silhouettes. Only the index range changes.
const COARSE_RING = [0, 2, 4, 5];

export function canopyRanges(indices, positions, sides) {
  const stride = 2 * sides + 1;
  const lobes = positions.length / (3 * stride);
  const extra = lobes * COARSE_RING.length * 9;
  const combined = new indices.constructor(indices.length + extra);
  combined.set(indices);
  let cursor = indices.length, error = 0;
  for (let i = 0; i < lobes; i++) {
    const base = i * stride;
    for (let s = 0; s < COARSE_RING.length; s++) {
      const a = COARSE_RING[s], b = COARSE_RING[(s + 1) % COARSE_RING.length];
      const left = base + a, right = base + b;
      combined[cursor++] = left; combined[cursor++] = left + sides; combined[cursor++] = right;
      combined[cursor++] = right; combined[cursor++] = left + sides; combined[cursor++] = right + sides;
      combined[cursor++] = left + sides; combined[cursor++] = base + 2 * sides; combined[cursor++] = right + sides;
      if ((b - a + sides) % sides === 1) continue;
      for (let ring = 0; ring <= sides; ring += sides) {
        const l = (left + ring) * 3, r = (right + ring) * 3;
        const mid = (base + ring + (a + 1) % sides) * 3;
        const dx = positions[mid] - (positions[l] + positions[r]) / 2;
        const dz = positions[mid + 2] - (positions[l + 2] + positions[r + 2]) / 2;
        error = Math.max(error, dx * dx + dz * dz);
      }
    }
  }
  return { combined, full: indices.length, coarse: extra, error: Math.sqrt(error) };
}

export function reduceCanopy(errorPixels, reduced, settings) {
  const threshold = settings.coarseErrorPixels * (reduced ? 1 + settings.hysteresis : 1 - settings.hysteresis);
  return errorPixels > 0 && errorPixels < threshold;
}

export function standMean(members, lookup) {
  let red = 0, green = 0, blue = 0, snow = 0, density = 0, area = 0;
  for (const tree of members) {
    const weight = (tree.crownScale ?? 1) ** 2;
    const sample = lookup(tree);
    area += weight;
    red += sample.rgb[0] * weight;
    green += sample.rgb[1] * weight;
    blue += sample.rgb[2] * weight;
    snow += sample.snow * weight;
    density += Math.max(0, Math.min(1, tree.foliageDensity ?? 1)) * weight;
  }
  return area > 0 ? { rgb: [red / area, green / area, blue / area], snow: snow / area, density: density / area } : null;
}
