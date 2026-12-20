// The shared runtime mask tile of P1: three library noises packed into linear R, G, B
// (alpha 255) with a linearly averaged mip chain, so a shader pays one fetch.
import { sha256Hex } from '../../../cache/DerivedCacheKey.js';
import { encodeUnorm8 } from './surfaceMips.js';

/**
 * @param {string[]} channels source directory names for R, G, B
 * @param {Record<string, { red: Float64Array, side: number, path?: string, sha256?: string }>} sources
 */
export async function bakeNoiseMask(channels, sources) {
  if (channels.length !== 3) throw new Error(`mask needs three channels (got ${channels.length})`);
  const planes = channels.map((name) => {
    const source = sources[name];
    if (!source) throw new Error(`mask source ${name} is missing`);
    return source;
  });
  const side = planes[0].side;
  if (planes.some(p => p.side !== side)) throw new Error('mask sources differ in size');
  const levels = [planes.map(p => p.red)];
  for (let s = side; s > 1; s >>= 1) {
    const half = s >> 1;
    levels.push(levels[levels.length - 1].map((red) => {
      const out = new Float64Array(half * half);
      for (let y = 0; y < half; y += 1) {
        for (let x = 0; x < half; x += 1) {
          const a = 2 * y * s + 2 * x;
          out[y * half + x] = (red[a] + red[a + 1] + red[a + s] + red[a + s + 1]) / 4;
        }
      }
      return out;
    }));
  }
  const texels = levels.reduce((sum, level) => sum + level[0].length, 0);
  const bytes = new Uint8Array(texels * 4);
  let o = 0;
  for (const level of levels) {
    for (let i = 0; i < level[0].length; i += 1) {
      bytes[o++] = encodeUnorm8(level[0][i]);
      bytes[o++] = encodeUnorm8(level[1][i]);
      bytes[o++] = encodeUnorm8(level[2][i]);
      bytes[o++] = 255;
    }
  }
  return {
    bytes,
    sidecar: {
      schema: 1,
      kind: 'noise-mask',
      channels: [...channels],
      width: side,
      mipCount: Math.log2(side) + 1,
      byteLength: bytes.byteLength,
      sourceDigests: Object.fromEntries(channels.map(name => [name, { path: sources[name].path ?? null, sha256: sources[name].sha256 ?? null }])),
      payloadDigest: await sha256Hex(bytes),
    },
  };
}
