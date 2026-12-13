export const SNOW_DEFORM_BRUSH_CAPACITY = 16;
export const SNOW_BRUSH_REACH_SCALE = 1.65;
export const SNOW_BRUSH_BIN_TEXELS = 32;
const WORDS_PER_BIN = 4;
const INDEX_BITS = 4;
const INDICES_PER_WORD = 8;

const wrap = (value, period) => ((value % period) + period) % period;

/** Packed queue-order brush indices; null means use the original full loop. */
export function buildSnowBrushBins(brushes, centerX, centerZ, size, window, output) {
  const axis = size / SNOW_BRUSH_BIN_TEXELS;
  if (!Number.isInteger(axis) || axis < 1 || !Number.isFinite(window) || window <= 0
      || !Number.isFinite(centerX) || !Number.isFinite(centerZ)
      || brushes.length > SNOW_DEFORM_BRUSH_CAPACITY || output.length !== axis * axis * WORDS_PER_BIN) return null;
  const binMetres = window / axis;
  const margin = window / size;
  output.fill(0);
  for (let i = 0; i < brushes.length; i++) {
    const brush = brushes[i];
    const x = Math.fround(brush.x - centerX), z = Math.fround(brush.z - centerZ);
    const radius = Math.fround(brush.radius), elongation = Math.fround(brush.elongation);
    if (![x, z, radius, elongation].every(Number.isFinite)
        || Math.abs(x) > window * 2 || Math.abs(z) > window * 2) return null;
    if (radius <= 0.001) continue;
    const reach = radius * Math.max(elongation, 1) * SNOW_BRUSH_REACH_SCALE + margin;
    if (!Number.isFinite(reach) || reach >= window / 2) return null;
    const bx = wrap(wrap(centerX, window) + x, window);
    const bz = wrap(wrap(centerZ, window) + z, window);
    const minX = Math.floor((bx - reach) / binMetres), maxX = Math.floor((bx + reach) / binMetres);
    const minZ = Math.floor((bz - reach) / binMetres), maxZ = Math.floor((bz + reach) / binMetres);
    // Full-axis spans would repeat bins at the seam; retain the control instead.
    if (maxX - minX >= axis || maxZ - minZ >= axis) return null;
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const base = (wrap(tz, axis) * axis + wrap(tx, axis)) * WORDS_PER_BIN;
        const count = output[base + 2];
        const word = Math.floor(count / INDICES_PER_WORD);
        output[base + word] |= i << ((count % INDICES_PER_WORD) * INDEX_BITS);
        output[base + 2] = count + 1;
      }
    }
  }
  return output;
}
