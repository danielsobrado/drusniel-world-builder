import * as THREE from 'three/webgpu';
import { oceanFftByteBudget } from './OceanFftGpuLayout.js';
import { OCEAN_GEOMETRY_FIELD, resolveOceanGeometrySpacing } from './OceanGeometrySpectrum.js';
import { OceanFftBreakerResources } from './OceanFftBreakerResources.js';
import { createOceanFftTwiddles } from './OceanFftTwiddles.js';

/**
 * Every GPU allocation of one FFT configuration (PR I phase I.2), sized by
 * OceanFftGpuLayout. Owned by OceanFftRuntime; nothing else creates or frees
 * these. Layout of the buffers: see OceanFftGpuLayout.js.
 *
 * Output: one RG16F RenderTarget array, layer c = cascade c, N×N, texel
 * (x, z) = (∂H/∂x, ∂H/∂z) at (x·L/N, z·L/N) — row z, column x, as written by
 * the output pass from screen coordinates. Linear data (NoColorSpace), repeat
 * wrapped, trilinear with a full mip chain.
 */
export class OceanFftGpuResources {
  constructor(topology, { breakers = null, geometrySpacingMeters = null, geometryGradient = false, shareEvolution = false, precomputeTwiddles = false } = {}) {
    this.geometrySpacingMeters = resolveOceanGeometrySpacing(geometrySpacingMeters);
    const { size, cascades, total } = topology;
    this.topology = topology;
    this.bytes = oceanFftByteBudget(topology);
    this.h0 = named(new THREE.StorageBufferAttribute(new Float32Array(4 * total), 4), 'ocean-fft-h0');
    this.cycles = named(new THREE.StorageBufferAttribute(new Float32Array(total), 1), 'ocean-fft-cycles');
    this.ping = named(new THREE.StorageBufferAttribute(new Float32Array(2 * total), 2), 'ocean-fft-ping');
    this.pong = named(new THREE.StorageBufferAttribute(new Float32Array(2 * total), 2), 'ocean-fft-pong');
    this.output = createFieldTarget(size, cascades, 'slope');
    // Vertex displacement samples level zero only. The spectral gradient is QA-only.
    const fields = geometryGradient ? Object.values(OCEAN_GEOMETRY_FIELD) : [OCEAN_GEOMETRY_FIELD.HEIGHT];
    this.geometryFields = this.geometrySpacingMeters === null ? null : Object.fromEntries(
      fields.map(name => [name, createFieldTarget(size, cascades, name, false)]));
    if (this.geometryFields) {
      const geometry = size * size * cascades * 4 * Object.keys(this.geometryFields).length;
      this.bytes = Object.freeze({ ...this.bytes, geometry, total: this.bytes.total + geometry });
    }
    this.breakers = breakers?.enabled ? new OceanFftBreakerResources(topology, breakers) : null;
    if (this.breakers) this.bytes = Object.freeze({ ...this.bytes, breakers: this.breakers.bytes,
      total: this.bytes.total + this.breakers.bytes });
    this.sharedSpectrum = shareEvolution && (this.breakers || this.geometryFields)
      ? named(new THREE.StorageBufferAttribute(new Float32Array(2 * total), 2), 'ocean-fft-shared-spectrum') : null;
    if (this.sharedSpectrum) {
      const sharedSpectrum = this.sharedSpectrum.array.byteLength;
      this.bytes = Object.freeze({ ...this.bytes, sharedSpectrum, total: this.bytes.total + sharedSpectrum });
    }
    this.twiddles = precomputeTwiddles
      ? named(new THREE.StorageBufferAttribute(createOceanFftTwiddles(size), 2), 'ocean-fft-twiddles') : null;
    if (this.twiddles) {
      const twiddles = this.twiddles.array.byteLength;
      this.bytes = Object.freeze({ ...this.bytes, twiddles, total: this.bytes.total + twiddles });
    }
    this.disposed = false;
  }

  /** Copy packed upload arrays into the input buffers; the renderer re-uploads on its next dispatch. */
  upload({ h0, cycles }) {
    this.h0.array.set(h0);
    this.cycles.array.set(cycles);
    this.h0.needsUpdate = true;
    this.cycles.needsUpdate = true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.output.dispose();
    for (const target of Object.values(this.geometryFields ?? {})) target.dispose();
    this.breakers?.dispose();
    // r187 BufferAttribute.dispose() makes the renderer destroy the GPU buffer.
    for (const buffer of [this.h0, this.cycles, this.ping, this.pong]) buffer.dispose();
    this.sharedSpectrum?.dispose();
    this.twiddles?.dispose();
  }
}

function named(attribute, name) {
  attribute.name = name;
  return attribute;
}

function createFieldTarget(size, cascades, name, mipmaps = true) {
  const target = new THREE.RenderTarget(size, size, {
    depth: cascades, type: THREE.HalfFloatType, format: THREE.RGFormat, colorSpace: THREE.NoColorSpace,
    generateMipmaps: mipmaps, minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, stencilBuffer: false,
  });
  target.texture.name = `ocean-fft-${name}`;
  return target;
}
