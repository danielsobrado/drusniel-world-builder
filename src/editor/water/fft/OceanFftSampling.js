import * as THREE from 'three/webgpu';
import { Fn, If, clamp, dFdx, dFdy, float, floor, int, length, log2, max, mix, smoothstep, texture, uniform, uniformArray, vec2 } from 'three/tsl';
import { mipLevelCount, unresolvedSlopeVariance } from './OceanFftFiltering.js';
import { cubicVarianceCoefficients } from './OceanFftCubic.js';
import { sampleOceanCubic } from './OceanFftCubicNodes.js';

/**
 * Shared shader-side view of the FFT output (PR I phase I.3): one per surface
 * view, bound by every water slot's material; the per-slot input is only the
 * cascade UV origin (OceanFftCoordinates). Not yet sampled by the water material
 * — I.4 calls `sampleOceanFftSlope` inside the sea detail slope.
 *
 * The texture node never points at a missing, half-written or disposed texture:
 * until the runtime publishes, and after it fails, it holds a 1×1 zero array
 * texture and `available` is 0. Swapping the value keeps the binding layout
 * (2D-array, filterable float), so it never recompiles a material.
 */
export class OceanFftBinding {
  constructor({ size, tileSizes, breakers = false, reconstruction = null, geometrySpacingMeters = null }) {
    // One vec4 per slot carries the origins: two cascades at most.
    if (tileSizes.length < 1 || tileSizes.length > 2) throw new RangeError('ocean fft: the binding supports 1–2 cascades.');
    this.size = size;
    this.tileSizes = Object.freeze([...tileSizes]);
    this.levels = mipLevelCount(size);
    this.fallback = createFallbackTexture(tileSizes.length);
    this.texture = texture(this.fallback);
    this.available = uniform(0).setName('oceanFftAvailable');
    this.unresolved = uniformArray(new Array(tileSizes.length * this.levels).fill(0), 'float').setName('oceanFftUnresolvedSlope');
    this.generation = -1;
    this.reconstruction = reconstruction?.enabled ? reconstruction : null;
    this.cubicVariance = this.reconstruction ? uniformArray(new Array(tileSizes.length * 2).fill(0), 'float')
      .setName('oceanFftCubicVariance') : null;
    this.breakers = breakers ? Object.fromEntries(['displacement', 'gradientDiagonal', 'gradientCross', 'foam']
      .map(name => [name, texture(this.fallback)])) : null;
    this.breakerAvailable = uniform(0).setName('oceanBreakerAvailable');
    this.geometrySpacingMeters = geometrySpacingMeters;
    this.geometryFields = geometrySpacingMeters === null ? null : {
      geometryHeight: texture(this.fallback),
    };
    this.geometryAvailable = uniform(0).setName('oceanGeometryAvailable');
  }

  /** Point the shared texture at the runtime's completed output, or back at the fallback. */
  update(output) {
    const ready = !!output?.texture && output.size === this.size && output.tileSizes?.length === this.tileSizes.length
      && output.tileSizes.every((tile, c) => tile === this.tileSizes[c]);
    this.texture.value = ready ? output.texture : this.fallback;
    this.available.value = ready ? 1 : 0;
    this.generation = ready ? output.generation : -1;
    const complete = ready && this.breakers && Object.keys(this.breakers).every(name => output.breakers?.[name]);
    if (this.breakers) for (const [name, node] of Object.entries(this.breakers)) {
      node.value = complete ? output.breakers[name] : this.fallback;
    }
    this.breakerAvailable.value = complete ? 1 : 0;
    const geometryReady = ready && this.geometryFields && output.geometry?.spacingMeters === this.geometrySpacingMeters
      && Object.keys(this.geometryFields).every(name => output.geometry[name]);
    if (this.geometryFields) for (const [name, node] of Object.entries(this.geometryFields)) {
      node.value = geometryReady ? output.geometry[name] : this.fallback;
    }
    this.geometryAvailable.value = geometryReady ? 1 : 0;
  }

  /**
   * Show another binding's current output (or the fallback): for a consumer outside the
   * surface view, whose binding is rebuilt and disposed with the view on a tier change.
   */
  mirror(source) {
    const ready = !!source && source.available.value === 1 && source.size === this.size
      && source.tileSizes.length === this.tileSizes.length && source.tileSizes.every((tile, c) => tile === this.tileSizes[c]);
    this.texture.value = ready ? source.texture.value : this.fallback;
    this.available.value = ready ? 1 : 0;
    if (this.breakers) for (const node of Object.values(this.breakers)) node.value = this.fallback;
    this.breakerAvailable.value = 0;
    if (this.geometryFields) for (const node of Object.values(this.geometryFields)) node.value = this.fallback;
    this.geometryAvailable.value = 0;
  }

  /** Per-level unresolved slope variance of each cascade's spectrum (OceanFftFiltering). */
  setSpectra(spectra) {
    const values = this.unresolved.array;
    spectra.forEach((spectrum, c) => {
      unresolvedSlopeVariance({ size: this.size, deltaK: spectrum.deltaK, power: spectrum.power })
        .forEach((value, level) => { values[c * this.levels + level] = value; });
      if (this.cubicVariance) {
        const [a, b] = cubicVarianceCoefficients({ size: this.size, deltaK: spectrum.deltaK, power: spectrum.power });
        this.cubicVariance.array[2 * c] = a;
        this.cubicVariance.array[2 * c + 1] = b;
      }
    });
  }

  dispose() {
    this.update(null);
    this.fallback.dispose();
  }
}

function createFallbackTexture(layers) {
  const fallback = new THREE.DataArrayTexture(new Uint16Array(2 * layers), 1, 1, layers);
  fallback.format = THREE.RGFormat;
  fallback.type = THREE.HalfFloatType;
  fallback.colorSpace = THREE.NoColorSpace;
  fallback.wrapS = fallback.wrapT = THREE.RepeatWrapping;
  fallback.magFilter = THREE.LinearFilter;
  fallback.minFilter = THREE.LinearFilter;
  fallback.generateMipmaps = false;
  fallback.name = 'ocean-fft-slope-fallback';
  fallback.needsUpdate = true;
  return fallback;
}

/**
 * Pixel footprint in metres: the longer screen-space step of chunk-local metres,
 * so grazing views (stretched footprint) filter on their long axis — the sea
 * goes rough, not glittery, toward the horizon. Fragment stage only.
 */
export function pixelFootprint(localXZ) {
  return max(length(dFdx(localXZ)), length(dFdy(localXZ)));
}

/**
 * Summed FFT slope (∂H/∂x, ∂H/∂z, world axes) and the slope variance its mips
 * could not show, at chunk-local metres `localXZ` of a chunk whose per-slot
 * cascade origins are `origin` (vec4: u0, v0, u1, v1). `lod` overrides the
 * footprint LOD (QA, compute). Callers weight it by `binding.available`.
 * `lods` is each cascade's mip level (debug views).
 */
export function sampleOceanFftSlope(binding, { origin, localXZ, footprint = null, lod = null }) {
  const reach = footprint ?? (lod === null ? pixelFootprint(localXZ) : null);
  const maxLevel = binding.levels - 1;
  let slope = vec2(0), unresolved = float(0);
  const lods = [];
  binding.tileSizes.forEach((tile, c) => {
    const texel = tile / binding.size;
    const level = lod === null
      ? clamp(log2(max(reach, texel).div(texel)), 0, maxLevel).toVar(`oceanFftLod${c}`)
      : float(lod);
    lods.push(level);
    const cascadeOrigin = c === 0 ? origin.xy : origin.zw;
    // No fract(): the repeat sampler wraps, and continuous UVs keep derivatives seam-free.
    const uv = cascadeOrigin.add(localXZ.div(tile));
    let band = binding.texture.sample(uv).depth(int(c)).level(level).xy;
    if (binding.reconstruction && reach !== null && lod === null) {
      const settings = binding.reconstruction;
      const weight = float(1).sub(smoothstep(settings.fullFootprintTexels, settings.fadeFootprintTexels,
        reach.div(texel))).toVar(`oceanCubicWeight${c}`);
      const linear = band;
      band = Fn(() => {
        const result = linear.toVar();
        If(weight.greaterThan(0), () => {
          result.assign(mix(linear, sampleOceanCubic(binding.texture, uv, binding.size, c), weight));
        });
        return result;
      })();
      const a = binding.cubicVariance.element(2 * c), b = binding.cubicVariance.element(2 * c + 1);
      unresolved = unresolved.add(weight.mul(a.sub(weight.mul(b))).max(0));
    }
    slope = slope.add(band);
    const low = floor(level), base = c * binding.levels;
    const lower = binding.unresolved.element(int(low).add(base));
    const upper = binding.unresolved.element(int(low).add(1).min(maxLevel).add(base));
    unresolved = unresolved.add(mix(lower, upper, level.sub(low)));
  });
  return { slope, unresolved, lods };
}

/** Mip-filtered coverage from the persistent per-band foam history. Fragment stage only. */
export function sampleOceanBreakerFoam(binding, { origin, localXZ }) {
  if (!binding.breakers) return float(0);
  const reach = pixelFootprint(localXZ);
  let uncovered = float(1);
  binding.tileSizes.forEach((tile, c) => {
    const texel = tile / binding.size;
    const level = clamp(log2(max(reach, texel).div(texel)), 0, binding.levels - 1);
    const uv = (c === 0 ? origin.xy : origin.zw).add(localXZ.div(tile));
    const foam = binding.breakers.foam.sample(uv).depth(int(c)).level(level).x.clamp(0, 1);
    uncovered = uncovered.mul(float(1).sub(foam));
  });
  return float(1).sub(uncovered).mul(binding.breakerAvailable);
}
