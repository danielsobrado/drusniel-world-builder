import { texture } from 'three/tsl';

/**
 * Samples an authored glTF texture with its loader-provided texture matrix.
 * Optimized assets move UV scale/offset into KHR_texture_transform, which the
 * loader writes to the texture's offset/repeat. A `texture(map, uv())` ignores
 * that matrix, so the forest-pack
 * conifers, whose crowns repeat their needle atlas ~16×, sampled one corner of
 * it and rendered as pale cream columns. Three applies it where no uv is given.
 */
export function authoredTexture(textureValue) {
  return texture(textureValue);
}
