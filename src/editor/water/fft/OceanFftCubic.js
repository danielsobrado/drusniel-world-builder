export const OCEAN_FFT_RECONSTRUCTION_DEFAULTS = Object.freeze({
  enabled: false, fullFootprintTexels: 0.35, fadeFootprintTexels: 1,
});

export function resolveOceanFftReconstruction(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('offshoreFft.reconstruction must be an object.');
  }
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(OCEAN_FFT_RECONSTRUCTION_DEFAULTS, key)) throw new RangeError(`offshoreFft.reconstruction.${key} is unknown.`);
  }
  const settings = { ...OCEAN_FFT_RECONSTRUCTION_DEFAULTS, ...source };
  if (typeof settings.enabled !== 'boolean'
    || !Number.isFinite(settings.fullFootprintTexels) || !Number.isFinite(settings.fadeFootprintTexels)
    || settings.fullFootprintTexels < 0 || settings.fadeFootprintTexels > 1
    || settings.fadeFootprintTexels - settings.fullFootprintTexels < 0.1) {
    throw new RangeError('offshoreFft.reconstruction requires an ordered footprint fade within [0, 1] texel.');
  }
  return Object.freeze(settings);
}

/** Positive, partition-of-unity cubic B-spline weights for samples i−1 … i+2. */
export function cubicWeights(t) {
  const t2 = t * t, t3 = t2 * t;
  return [(1 - t) ** 3 / 6, (3 * t3 - 6 * t2 + 4) / 6,
    (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6];
}

const wrap = (i, n) => ((i % n) + n) % n;

/** Independent 16-tap periodic CPU oracle; UV is normalized with texel-centre convention. */
export function cubicSamplePeriodic(values, size, u, v, channels = 2) {
  const x = u * size - 0.5, y = v * size - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y);
  const wx = cubicWeights(x - ix), wy = cubicWeights(y - iy);
  const out = new Array(channels).fill(0);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const index = (wrap(iy + j - 1, size) * size + wrap(ix + i - 1, size)) * channels;
    for (let c = 0; c < channels; c++) out[c] += values[index + c] * wx[i] * wy[j];
  }
  return out;
}

const responseCache = new Map();
const QUADRATURE = 8;

/** Phase-averaged energy and cross response of linear and cubic reconstruction in one axis. */
function axisResponse(size) {
  if (responseCache.has(size)) return responseCache.get(size);
  const response = Array.from({ length: size }, (_, i) => {
    const k = 2 * Math.PI * i / size;
    let linear = 0, cubic = 0, cross = 0;
    for (let n = 0; n < QUADRATURE; n++) {
      const t = (n + 0.5) / QUADRATURE;
      const weights = cubicWeights(t);
      const lr = 1 - t + t * Math.cos(k), li = t * Math.sin(k);
      let cr = 0, ci = 0;
      for (let j = 0; j < 4; j++) {
        cr += weights[j] * Math.cos((j - 1) * k);
        ci += weights[j] * Math.sin((j - 1) * k);
      }
      linear += lr * lr + li * li;
      cubic += cr * cr + ci * ci;
      cross += lr * cr + li * ci;
    }
    return [linear / QUADRATURE, cubic / QUADRATURE, cross / QUADRATURE];
  });
  responseCache.set(size, response);
  return response;
}

/** Additional unresolved variance versus the existing linear path.
 * If q is the cubic mix, energy loss = q*A − q²*B. The baseline mip policy is unchanged.
 */
export function cubicVarianceCoefficients({ size, deltaK, power }) {
  const response = axisResponse(size);
  let a = 0, b = 0;
  const signed = i => i < size / 2 ? i : i - size;
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const energy = power[z * size + x] * deltaK ** 2 * (signed(x) ** 2 + signed(z) ** 2);
    if (energy === 0) continue;
    const rx = response[x], rz = response[z];
    const l = rx[0] * rz[0], c = rx[1] * rz[1], cross = rx[2] * rz[2];
    a += 2 * energy * (l - cross);
    b += energy * (l + c - 2 * cross);
  }
  return [Math.max(0, a), Math.max(0, b)];
}
