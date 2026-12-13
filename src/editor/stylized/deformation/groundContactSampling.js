export const DEFORMATION_WINDOW_METRES = 16;
export const DEFORMATION_TEXELS = 256;
export const TIME_PERIOD = 2048;
export const WINDOW_ID_PERIOD = 256;
export const PRINT_FADE_START = 0.4;

const mod = (value, period) => value - Math.floor(value / period) * period;

/** CPU reference: validate each texel before interpolating its scalar depth. */
export function sampleGroundContact(origin, local, read, time, lifetime) {
  const window = DEFORMATION_WINDOW_METRES;
  const n = DEFORMATION_TEXELS;
  const axes = [0, 1].map(axis => {
    const f = (mod(origin[axis], window) + local[axis]) * n / window - 0.5;
    return { base: Math.floor(f), weight: mod(f, 1), window: Math.floor(origin[axis] / window) };
  });
  const [x, z] = axes;
  const tap = (dx, dz) => {
    const ix = x.base + dx, iz = z.base + dz;
    const texel = read(mod(ix, n), mod(iz, n));
    const wx = mod(x.window + Math.floor(ix / n), WINDOW_ID_PERIOD);
    const wz = mod(z.window + Math.floor(iz / n), WINDOW_ID_PERIOD);
    if (texel[2] !== wx || texel[3] !== wz) return 0;
    const age = mod(time - texel[1], TIME_PERIOD);
    const t = Math.max(0, Math.min(1, (age / lifetime - PRINT_FADE_START) / (1 - PRINT_FADE_START)));
    return texel[0] * (1 - t * t * (3 - 2 * t));
  };
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(mix(tap(0, 0), tap(1, 0), x.weight), mix(tap(0, 1), tap(1, 1), x.weight), z.weight);
}
