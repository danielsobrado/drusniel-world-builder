// P1 surface planes: full mip chains built from the unquantized level above, then packed
// as two linear RGBA8 planes, A=[nx, ny, H, C] and B=[gain/scale, R, m, AO], all A mips
// then all B mips (docs/plans/visual-realism/02-material-recipes-2026-12-20.md).
import { sat } from '../realismMath.js';

export const SURFACE_CHANNELS = Object.freeze(['nx', 'ny', 'nz', 'H', 'C', 'gain', 'R', 'm', 'AO']);
const LINEAR = Object.freeze(['H', 'C', 'gain', 'm', 'AO']);

/** @returns {{ side: number } & Record<string, Float64Array>} */
export function createSurfaceLevel(side) {
  const level = { side };
  for (const channel of SURFACE_CHANNELS) level[channel] = new Float64Array(side * side);
  return level;
}

/** Halve a level: unit normals averaged then renormalized (+Z fallback), roughness by its fourth power. */
export function downsampleSurfaceLevel(level) {
  const side = level.side >> 1;
  const out = createSurfaceLevel(side);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const taps = [
        (2 * y) * level.side + 2 * x, (2 * y) * level.side + 2 * x + 1,
        (2 * y + 1) * level.side + 2 * x, (2 * y + 1) * level.side + 2 * x + 1,
      ];
      const o = y * side + x;
      let nx = 0;
      let ny = 0;
      let nz = 0;
      let r4 = 0;
      for (const t of taps) {
        nx += level.nx[t];
        ny += level.ny[t];
        nz += level.nz[t];
        r4 += level.R[t] ** 4;
      }
      const length = Math.hypot(nx, ny, nz);
      if (length > 1e-6) {
        out.nx[o] = nx / length;
        out.ny[o] = ny / length;
        out.nz[o] = nz / length;
      } else {
        out.nz[o] = 1;
      }
      out.R[o] = (r4 / 4) ** 0.25;
      for (const channel of LINEAR) {
        const c = level[channel];
        out[channel][o] = (c[taps[0]] + c[taps[1]] + c[taps[2]] + c[taps[3]]) / 4;
      }
    }
  }
  return out;
}

/** Every level from `level0` down to 1². */
export function buildSurfaceMips(level0) {
  if (level0.side < 1 || (level0.side & (level0.side - 1)) !== 0) throw new RangeError(`side must be a power of two (got ${level0.side})`);
  const levels = [level0];
  while (levels[levels.length - 1].side > 1) levels.push(downsampleSurfaceLevel(levels[levels.length - 1]));
  return levels;
}

/** floor(255*sat(x)+.5) */
export function encodeUnorm8(x) {
  return Math.floor(255 * sat(x) + 0.5);
}

/** Texels in a full chain from side² to 1². */
export function mipTexelCount(side) {
  let total = 0;
  for (let s = side; s >= 1; s >>= 1) total += s * s;
  return total;
}

/** Pack all A mips then all B mips into one tightly packed byte array. */
export function packSurfaceMips(levels, gainEncodeScale) {
  const texels = levels.reduce((sum, level) => sum + level.side * level.side, 0);
  const bytes = new Uint8Array(texels * 8);
  let o = 0;
  for (const level of levels) {
    for (let i = 0; i < level.side * level.side; i += 1) {
      bytes[o++] = encodeUnorm8(level.nx[i] * 0.5 + 0.5);
      bytes[o++] = encodeUnorm8(level.ny[i] * 0.5 + 0.5);
      bytes[o++] = encodeUnorm8(level.H[i]);
      bytes[o++] = encodeUnorm8(level.C[i]);
    }
  }
  for (const level of levels) {
    for (let i = 0; i < level.side * level.side; i += 1) {
      bytes[o++] = encodeUnorm8(level.gain[i] / gainEncodeScale);
      bytes[o++] = encodeUnorm8(level.R[i]);
      bytes[o++] = encodeUnorm8(level.m[i]);
      bytes[o++] = encodeUnorm8(level.AO[i]);
    }
  }
  return bytes;
}

/** Decode a packed tangent normal: z from sqrt(max(0, 1-dot(xy,xy))), then normalized. */
export function decodePackedNormal(xByte, yByte) {
  const x = xByte / 255 * 2 - 1;
  const y = yByte / 255 * 2 - 1;
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
