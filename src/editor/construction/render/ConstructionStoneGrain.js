import * as THREE from 'three/webgpu';
import {
  bumpMap, materialColor, materialNormal, materialRoughness, texture, uv,
} from 'three/tsl';
import {
  STONE_GRAIN_MEAN,
  STONE_GRAIN_METRES,
  STONE_GRAIN_URL,
} from './ConstructionStoneGrainConfig.js';

/**
 * Scanned micro-surface on near stones: pores, grit and roughness from a CC0
 * scan (assets/textures/stone-grain), layered over the Tiny Glade look rather
 * than replacing it. Brightness and roughness are factors around 1 (the bake's
 * mean is divided out), so the palette's vertex colour and the style's
 * roughness keep their averages; the height bumps on top of whatever normal
 * map the material already has, a style's or an imported preset's.
 */

let shared = null;

/** Loaded once per session on the first stone material, or null where images cannot load. */
export function sharedStoneGrainTexture() {
  if (shared === null) {
    if (typeof Image === 'undefined') {
      shared = false;
    } else {
      const grain = new THREE.TextureLoader().load(STONE_GRAIN_URL);
      grain.name = 'construction-stone-grain';
      grain.colorSpace = THREE.NoColorSpace;
      grain.wrapS = THREE.RepeatWrapping;
      grain.wrapT = THREE.RepeatWrapping;
      grain.anisotropy = 4;
      shared = grain;
    }
  }
  return shared || null;
}

/**
 * @param options.albedo 0..1 share of the scan's brightness variation
 * @param options.roughness 0..1 share of its roughness variation
 * @param options.bump bump scale of its height, 0 for none
 * @param options.uvDensity the stone UVs' texels per metre
 */
export function applyStoneGrain(material, grain, { albedo, roughness, bump, uvDensity }) {
  if (!grain) return material;
  const sample = texture(grain, uv().div(uvDensity * STONE_GRAIN_METRES));
  const factor = (channel, strength) => channel.div(STONE_GRAIN_MEAN).sub(1).mul(strength).add(1);
  material.colorNode = (material.colorNode ?? materialColor).mul(factor(sample.r, albedo));
  material.roughnessNode = (material.roughnessNode ?? materialRoughness).mul(factor(sample.b, roughness)).clamp(0, 1);
  if (bump > 0) material.normalNode = bumpMap(sample.g, bump, materialNormal);
  material.needsUpdate = true;
  return material;
}
