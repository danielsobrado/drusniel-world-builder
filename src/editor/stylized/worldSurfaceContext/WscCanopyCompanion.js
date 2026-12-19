import * as THREE from 'three/webgpu';
import { WSC_RESOLUTION, computeWindowMask, wscUniforms } from './WorldSurfaceContextState.js';
import { bilinearTexels } from '../../materials/TerrainSlotBindings.js';
import { min, vec2 } from 'three/tsl';

/**
 * Optional fourth World Surface Context texture (plan V01): RGBA8, linear (not sRGB),
 * clamp-to-edge, no mipmaps, at the WSC's 128 × 128 over 128 m.
 *
 *   RGB = linear canopy reflectance of the texel's biome (V01's leaf colour estimate)
 *   A   = direct-sun permission (0 until certified)
 *
 * Allocated only when a vegetation response provider needs it: 65,536 bytes per full upload,
 * one build buffer, one published buffer (which is the texture's own data and the rebuild
 * cache's reuse source) and one GPU texture. Invalid texels are 0, so a missing palette or
 * an unloaded chunk returns the unfiltered sky (canopyFill.js).
 */
export const WSC_CANOPY_BYTES = WSC_RESOLUTION * WSC_RESOLUTION * 4;

let texture = null;

/** The companion texture, created on first request. */
export function ensureWscCanopyTexture() {
  if (texture) return texture;
  texture = new THREE.DataTexture(new Uint8Array(WSC_CANOPY_BYTES), WSC_RESOLUTION, WSC_RESOLUTION, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = 'wsc-canopy-companion';
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Null while no provider asked for it: the disabled path holds no allocation. */
export function wscCanopyTexture() {
  return texture;
}

export function clearWscCanopyTexture() {
  if (!texture) return;
  texture.image.data.fill(0);
  texture.needsUpdate = true;
}

/** Frees the texture with its owner (WSC disposal or a world switch that drops the provider). */
export function releaseWscCanopyTexture() {
  texture?.dispose();
  texture = null;
}

/**
 * Writes one texel. `palette` is the 256-entry linear table (canopyFillPalette.js); its bytes
 * are pre-quantised, so writing costs three copies.
 */
export function writeWscCanopyTexel(buffer, offset, paletteBytes, tileId, valid) {
  if (!valid || !paletteBytes) {
    buffer[offset] = 0; buffer[offset + 1] = 0; buffer[offset + 2] = 0; buffer[offset + 3] = 0;
    return;
  }
  const entry = (tileId & 255) * 3;
  buffer[offset] = paletteBytes[entry];
  buffer[offset + 1] = paletteBytes[entry + 1];
  buffer[offset + 2] = paletteBytes[entry + 2];
  buffer[offset + 3] = 0; // V02 permission: none until certified
}

/**
 * Canopy colour at a render-space XZ, with the WSC window mask (0 outside the window or
 * before the first publication). Four texel loads, no sampler binding. An
 * invalid texel holds zero, which scales C without changing its chroma, so blending toward
 * it never tints; the caller multiplies its canopy weight by `windowInside`.
 */
export function sampleWscCanopyColour(xzNode) {
  const uv = xzNode.sub(wscUniforms.renderOrigin).mul(wscUniforms.inverseSpan);
  const { texels, blend } = bilinearTexels(ensureWscCanopyTexture(), uv.clamp(vec2(0), vec2(1)));
  // A blocked corner with a tiny interpolation weight must still veto a gap.
  const [a, b, c, d] = texels;
  const permission = min(min(a.a, b.a), min(c.a, d.a));
  return { colour: blend(texels).rgb, permission, windowInside: computeWindowMask(uv) };
}
