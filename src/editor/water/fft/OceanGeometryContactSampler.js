import { TAU } from './OceanFftConstants.js';
import { OCEAN_FFT_TIME_TICKS } from './OceanFftGpuLayout.js';
import { oceanGeometryBandWeight } from './OceanGeometrySpectrum.js';
import { positiveMod } from './OceanFftCoordinates.js';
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
    this.layout = null;
    this.roots = null;
  }

  update(snapshot) {
    if (!snapshot) { this.clear(); return; }
    if (snapshot === this.snapshot) return;
    this.snapshot = snapshot;
  }

  ensureLayout() {
    const { topology, spacingMeters } = this.snapshot;
    if (this.layout?.topology === topology && this.layout.spacingMeters === spacingMeters) return;
    this.layout = { topology, spacingMeters };
    const { size } = topology;
    this.roots = {
      cos: Float64Array.from({ length: size }, (_, i) => Math.cos(TAU * i / size)),
      sin: Float64Array.from({ length: size }, (_, i) => Math.sin(TAU * i / size)),
    };
    this.layers = topology.tileSizes.map((tile, c) => this.buildLayer(tile, c));
  }

  buildLayer(tile, cascade) {
    const { topology: { size, modes }, spacingMeters } = this.snapshot;
    const list = [];
    // Only the retained band can contribute. Its topology does not change with weather.
    const radius = Math.min(size / 2 - 1, Math.ceil(tile * 0.5 / spacingMeters));
    for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) {
      if (x === 0 && z === 0) continue;
      const gain = oceanGeometryBandWeight(TAU / tile * Math.hypot(x, z), spacingMeters);
      if (gain === 0) continue;
      const p = x & (size - 1), q = z & (size - 1);
      const i = cascade * modes + q * size + p;
      list.push({ p, q, i, gain, re: 0, im: 0 });
    }
    return { tile, list, active: [], evolvedTick: null, evolvedUpload: null, cache: new Map() };
  }

  evolve(layer) {
    const { tick, upload } = this.snapshot;
    if (layer.evolvedTick === tick && layer.evolvedUpload === upload) return;
    layer.cache.clear();
    layer.active.length = 0;
    for (const mode of layer.list) {
      const i = mode.i, offset = 4 * i;
      const a = upload.h0[offset], b = upload.h0[offset + 1], c0 = upload.h0[offset + 2], d = upload.h0[offset + 3];
      if (a === 0 && b === 0 && c0 === 0 && d === 0) continue;
      const turns = (Math.imul(upload.cycles[i], tick) >>> 0) & (OCEAN_FFT_TIME_TICKS - 1);
      const phase = TAU * turns / OCEAN_FFT_TIME_TICKS;
      const c = Math.cos(phase), s = Math.sin(phase);
      mode.re = (a * c + b * s + c0 * c - d * s) * mode.gain;
      mode.im = (b * c - a * s + d * c + c0 * s) * mode.gain;
      layer.active.push(mode);
    }
    layer.evolvedTick = tick;
    layer.evolvedUpload = upload;
  }

  texel(layer, x, z) {
    const { size } = this.snapshot.topology;
    const mask = size - 1;
    x &= mask; z &= mask;
    this.evolve(layer);
    const key = z * size + x;
    const cached = layer.cache.get(key);
    if (cached !== undefined) return cached;
    let value = 0;
    for (const mode of layer.active) {
      const index = (mode.p * x + mode.q * z) & mask;
      value += mode.re * this.roots.cos[index] - mode.im * this.roots.sin[index];
    }
    // GPU attachment rounding can differ by one half-float ulp.
    value = halfToFloat(floatToHalf(value));
    if (layer.cache.size >= MAX_CACHED_TEXELS) layer.cache.delete(layer.cache.keys().next().value);
    layer.cache.set(key, value);
    return value;
  }

  sample(x, z) {
    if (!this.snapshot || !Number.isFinite(x) || !Number.isFinite(z)) return 0;
    this.ensureLayout();
    const { size } = this.snapshot.topology;
    let height = 0;
    for (const layer of this.layers) {
      const u = positiveMod(x, layer.tile) / layer.tile * size - 0.5;
      const v = positiveMod(z, layer.tile) / layer.tile * size - 0.5;
      const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      const top = this.texel(layer, i, j) * (1 - a)
        + (a === 0 ? 0 : this.texel(layer, i + 1, j) * a);
      if (b === 0) { height += top; continue; }
      const bottom = this.texel(layer, i, j + 1) * (1 - a)
        + (a === 0 ? 0 : this.texel(layer, i + 1, j + 1) * a);
      height += top * (1 - b) + bottom * b;
    }
    return height;
  }
}
