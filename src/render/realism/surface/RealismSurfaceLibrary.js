// Loads P1 bakes for P2 sampling on approach: manifest, then each variant's .bin,
// checked against its payload digest (a mismatch is fetched again once, then dropped).
// Level 0 of plane A and B goes into two DataArrayTextures whose mips the GPU builds:
// Three r187 uploads custom mips only for 2D data textures, so the baked mips stay the
// CPU reference. The mask tile keeps its baked mips. Missing files are a fallback, never
// an error: every material keeps its host look until `ready`.
import * as THREE from 'three/webgpu';
import { sha256Hex } from '../../../cache/DerivedCacheKey.js';
import { mipTexelCount } from '../recipes/surfaceMips.js';

function arrayTexture(data, side, layers) {
  const texture = new THREE.DataArrayTexture(data, side, side, layers);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function maskTexture(bytes, side) {
  const mipmaps = [];
  let offset = 0;
  for (let s = side; s >= 1; s >>= 1) {
    mipmaps.push({ data: bytes.subarray(offset, offset + s * s * 4), width: s, height: s });
    offset += s * s * 4;
  }
  const texture = new THREE.DataTexture(mipmaps[0].data, side, side, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.mipmaps = mipmaps;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export class RealismSurfaceLibrary {
  /**
   * @param {{ baseUrl: string, table: object, variants: string[], maxSurfaces: number,
   *   fetch?: typeof fetch, digest?: (bytes: Uint8Array) => Promise<string> }} options
   */
  constructor({ baseUrl, table, variants, maxSurfaces, fetch: fetchImpl = globalThis.fetch?.bind(globalThis), digest = sha256Hex }) {
    this.url = `${baseUrl ?? '/'}${table.url}`;
    this.table = table;
    this.requested = variants.slice(0, Math.max(0, maxSurfaces));
    this.fetch = fetchImpl;
    this.digest = digest;
    this.resources = null;
    this.layers = new Map();
    this.reasons = [];
    this.revision = 0;
    this.loading = null;
    if (variants.length > this.requested.length) this.reasons.push(`surfaces:over-budget-${variants.length}>${maxSurfaces}`);
  }

  get ready() {
    return this.resources !== null;
  }

  /** Start loading once; resolves with whether any variant is resident. */
  load() {
    this.loading ??= this.loadAll().catch((error) => {
      this.reasons.push(`library:${error.message}`);
      return false;
    });
    return this.loading;
  }

  async fetchBytes(name, cache = 'default') {
    const response = await this.fetch(`${this.url}${name}`, { cache });
    if (!response.ok) throw new Error(`missing-${name}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async fetchVerified(name, digest) {
    for (const cache of ['default', 'reload']) {
      const bytes = await this.fetchBytes(name, cache);
      if (await this.digest(bytes) === digest) return bytes;
      this.reasons.push(`${name}:digest-mismatch-${cache}`);
    }
    return null;
  }

  async loadAll() {
    if (!this.requested.length || !this.fetch) return false;
    const manifest = JSON.parse(new TextDecoder().decode(await this.fetchBytes('manifest.json')));
    const byId = new Map(manifest.variants.map(v => [v.id, v]));
    const planes = [];
    let side = 0;
    for (const id of this.requested) {
      const entry = byId.get(id);
      if (!entry) {
        this.reasons.push(`${id}:not-in-manifest`);
        continue;
      }
      const sidecar = JSON.parse(new TextDecoder().decode(await this.fetchBytes(entry.sidecar)));
      const bytes = await this.fetchVerified(entry.bin, entry.payloadDigest);
      if (!bytes) continue;
      if (side && sidecar.width !== side) {
        this.reasons.push(`${id}:size-${sidecar.width}`);
        continue;
      }
      side = sidecar.width;
      const level0 = side * side * 4;
      const bOffset = mipTexelCount(side) * 4;
      if (bytes.byteLength !== sidecar.byteLength || bytes.byteLength < bOffset + level0) {
        this.reasons.push(`${id}:truncated`);
        continue;
      }
      planes.push({ id, sidecar, a: bytes.subarray(0, level0), b: bytes.subarray(bOffset, bOffset + level0) });
    }
    if (!planes.length || !manifest.mask) {
      if (!manifest.mask) this.reasons.push('mask:not-in-manifest');
      return false;
    }
    const mask = await this.fetchVerified(manifest.mask.bin, manifest.mask.payloadDigest);
    const maskSide = JSON.parse(new TextDecoder().decode(await this.fetchBytes(manifest.mask.sidecar))).width;
    if (!mask) return false;
    const layerBytes = side * side * 4;
    const a = new Uint8Array(layerBytes * planes.length);
    const b = new Uint8Array(layerBytes * planes.length);
    planes.forEach((plane, layer) => {
      a.set(plane.a, layer * layerBytes);
      b.set(plane.b, layer * layerBytes);
      this.layers.set(plane.id, { layer, repeatM: plane.sidecar.P, sidecar: plane.sidecar });
    });
    this.gainEncodeScale = planes[0].sidecar.gainEncodeScale;
    this.resources = Object.freeze({
      planeA: arrayTexture(a, side, planes.length),
      planeB: arrayTexture(b, side, planes.length),
      mask: maskTexture(mask, maskSide),
    });
    this.revision += 1;
    return true;
  }

  /**
   * Row uniforms for a variant: [layer, 1/repeat, weight, familyRoughness]; weight 0
   * (identity) when the variant is not resident.
   */
  rowFor(variantId, familyRoughness, weight) {
    const resident = variantId ? this.layers.get(variantId) : null;
    return resident ? [resident.layer, 1 / resident.repeatM, weight, familyRoughness] : [0, 1, 0, 0];
  }

  /** Bytes resident on the GPU, counting generated mips (4/3). */
  get residentBytes() {
    if (!this.resources) return 0;
    const side = this.resources.planeA.image.width;
    const maskSide = this.resources.mask.image.width;
    return Math.round(side * side * 4 * this.layers.size * 2 * 4 / 3) + mipTexelCount(maskSide) * 4;
  }

  dispose() {
    if (this.resources) for (const texture of Object.values(this.resources)) texture.dispose();
    this.resources = null;
    this.layers.clear();
    this.loading = null;
  }
}
