import * as THREE from 'three/webgpu';
import { Fn, If, abs, float, max, mix, smoothstep, texture, uniform } from 'three/tsl';
import { cloudFbm2 } from './cloudNoise.js';
import { CLOUD_CACHE_EDGE, CLOUD_CACHE_EXTENT, CLOUD_CACHE_SIZE } from './cloudNoiseCachePolicy.js';

export const cloudNoiseCacheState = {
  active: uniform(0),
  center: uniform(new THREE.Vector2()),
};

let target = null;

export function cloudNoiseCacheRequested() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('cloudNoiseCache') === '1';
}

/** Stable binding: meadow materials can be constructed before the sky owner. */
export function cloudNoiseCacheTarget() {
  if (!target) {
    target = new THREE.RenderTarget(CLOUD_CACHE_SIZE, CLOUD_CACHE_SIZE, {
      format: THREE.RedFormat, type: THREE.HalfFloatType, colorSpace: THREE.NoColorSpace,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    });
    target.texture.name = 'cloud-low-noise-cache';
  }
  return target;
}

/** Blend to the original procedural noise before leaving the valid cache domain. */
export function cachedCloudFbm2(position) {
  const { active, center } = cloudNoiseCacheState;
  const half = CLOUD_CACHE_EXTENT / 2;
  const cacheTexture = cloudNoiseCacheTarget().texture;
  return Fn(() => {
    const delta = position.sub(center).toVar();
    const edge = max(abs(delta.x), abs(delta.y)).toVar();
    const out = float(0).toVar();
    If(active.greaterThan(0.5).and(edge.lessThan(half)), () => {
      const sampled = texture(cacheTexture, delta.div(CLOUD_CACHE_EXTENT).add(0.5)).level(0).r.toVar();
      If(edge.lessThanEqual(half - CLOUD_CACHE_EDGE), () => {
        out.assign(sampled);
      }).Else(() => {
        out.assign(mix(sampled, cloudFbm2(position), smoothstep(half - CLOUD_CACHE_EDGE, half, edge)));
      });
    }).Else(() => {
      out.assign(cloudFbm2(position));
    });
    return out;
  })();
}
