import { TAU } from './OceanFftConstants.js';
import { OCEAN_FFT_TIME_TICKS } from './OceanFftGpuLayout.js';
import { oceanGeometryBandWeight } from './OceanGeometrySpectrum.js';
import { positiveMod } from './OceanFftCoordinates.js';
import { signedIndex } from './OceanSpectrum.js';
import { floatToHalf, halfToFloat } from '../WaterField.js';

const MAX_CACHED_TEXELS = 256;

/** CPU contact reference of the published RG16F height field. Sparse retained
 * modes, lazy per-tick evolution, bounded texel cache; never reads back the GPU.
 */
export class OceanGeometryContactSampler {
  constructor() {
    this.clear();
  }

  clear() {
    this.snapshot = null;
    this.layers = [];
  }

  update(snapshot) {
    if (!snapshot) { this.clear(); return; }
    if (snapshot === this.snapshot) return;
    const previous = this.snapshot;
    this.snapshot = snapshot;
    if (!previous || previous.upload !== snapshot.upload || previous.topology !== snapshot.topology
      || previous.spacingMeters !== snapshot.spacingMeters) {
      this.layers = snapshot.topology.tileSizes.map((tile, c) => this.buildLayer(tile, c));
    }
    for (const layer of this.layers) {
      layer.evolvedTick = null;
      layer.cache.clear();
    }
  }

  buildLayer(tile, cascade) {
    const { topology: { size, modes }, upload, spacingMeters } = this.snapshot;
    const list = [];
    for (let q = 0; q < size; q++) for (let p = 0; p < size; p++) {
      if ((p === 0 && q === 0) || p === size / 2 || q === size / 2) continue;
      const gain = oceanGeometryBandWeight(TAU / tile * Math.hypot(signedIndex(p, size), signedIndex(q, size)), spacingMeters);
      if (gain === 0) continue;
      const i = cascade * modes + q * size + p, at = 4 * i;
      const [a, b, c, d] = upload.h0.subarray(at, at + 4);
      if (a === 0 && b === 0 && c === 0 && d === 0) continue;
      list.push({ p, q, a: a * gain, b: b * gain, c: c * gain, d: d * gain,
        cycles: upload.cycles[i], re: 0, im: 0 });
    }
    return { tile, list, evolvedTick: null, cache: new Map() };
  }

  evolve(layer) {
    const { tick } = this.snapshot;
    if (layer.evolvedTick === tick) return;
    for (const mode of layer.list) {
      const turns = (Math.imul(mode.cycles, tick) >>> 0) & (OCEAN_FFT_TIME_TICKS - 1);
      const phase = TAU * turns / OCEAN_FFT_TIME_TICKS;
      const c = Math.cos(phase), s = Math.sin(phase);
      mode.re = mode.a * c + mode.b * s + mode.c * c - mode.d * s;
      mode.im = mode.b * c - mode.a * s + mode.d * c + mode.c * s;
    }
    layer.evolvedTick = tick;
  }

  texel(layer, x, z) {
    const { size } = this.snapshot.topology;
    x = positiveMod(x, size); z = positiveMod(z, size);
    const key = z * size + x;
    if (layer.cache.has(key)) return layer.cache.get(key);
    this.evolve(layer);
    let value = 0;
    for (const mode of layer.list) {
      const angle = TAU * ((mode.p * x + mode.q * z) % size) / size;
      value += mode.re * Math.cos(angle) - mode.im * Math.sin(angle);
    }
    // GPU attachment rounding can differ by one half-float ulp.
    value = halfToFloat(floatToHalf(value));
    if (layer.cache.size >= MAX_CACHED_TEXELS) layer.cache.delete(layer.cache.keys().next().value);
    layer.cache.set(key, value);
    return value;
  }

  sample(x, z) {
    if (!this.snapshot || !Number.isFinite(x) || !Number.isFinite(z)) return 0;
    const { size } = this.snapshot.topology;
    let height = 0;
    for (const layer of this.layers) {
      const u = positiveMod(x, layer.tile) / layer.tile * size - 0.5;
      const v = positiveMod(z, layer.tile) / layer.tile * size - 0.5;
      const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      const top = this.texel(layer, i, j) * (1 - a) + this.texel(layer, i + 1, j) * a;
      const bottom = this.texel(layer, i, j + 1) * (1 - a) + this.texel(layer, i + 1, j + 1) * a;
      height += top * (1 - b) + bottom * b;
    }
    return height;
  }
}
