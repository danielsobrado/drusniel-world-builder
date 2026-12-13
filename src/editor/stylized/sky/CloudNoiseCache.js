import * as THREE from 'three/webgpu';
import { uniform, uv, vec4 } from 'three/tsl';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { cloudFbm2 } from './cloudNoise.js';
import { CLOUD_CACHE_EXTENT, cloudCacheWindow } from './cloudNoiseCachePolicy.js';
import { cloudNoiseCacheState, cloudNoiseCacheTarget } from './cloudNoiseCacheState.js';

let owner = null;

/** Cache the immutable noise function, not the time-dependent cloud cover. */
export class CloudNoiseCache {
  constructor() {
    this.target = cloudNoiseCacheTarget();
    this.center = null;
    this.failed = false;
    this.disposed = false;
    this.backend = null;
    this.device = null;
    this.bakeCenter = uniform(new THREE.Vector2());
    const material = new THREE.NodeMaterial();
    material.name = 'cloud-low-noise-cache';
    material.fragmentNode = vec4(cloudFbm2(this.bakeCenter.add(uv().sub(0.5).mul(CLOUD_CACHE_EXTENT))), 0, 0, 1);
    material.toneMapped = false;
    material.depthTest = false;
    material.depthWrite = false;
    material.blending = THREE.NoBlending;
    this.quad = new THREE.QuadMesh(material);
    owner = this;
    cloudNoiseCacheState.active.value = 0;
  }

  update(renderer, focus, enabled) {
    if (owner !== this || this.disposed) return false;
    const state = cloudNoiseCacheState;
    const backend = renderer?.backend;
    if (!enabled || this.failed || !backend?.isWebGPUBackend || !backend.device
        || renderer.hasInitialized?.() === false || renderer._isDeviceLost) {
      state.active.value = 0;
      return false;
    }
    if (this.backend && (this.backend !== backend || this.device !== backend.device)) {
      this.failed = true;
      state.active.value = 0;
      return false;
    }
    const next = cloudCacheWindow(focus.x, focus.y, this.center);
    if (!next) {
      state.active.value = 0;
      return false;
    }
    if (next === this.center) {
      state.active.value = 1;
      return false;
    }
    this.backend = backend;
    this.device = backend.device;
    state.active.value = 0;
    this.bakeCenter.value.set(next.x, next.y);
    const previousTarget = renderer.getRenderTarget();
    const previousMrt = renderer.getMRT?.() ?? null;
    try {
      try {
        renderer.setMRT?.(null);
        renderer.setRenderTarget(this.target);
        this.quad.render(renderer);
      } finally {
        renderer.setRenderTarget(previousTarget);
        renderer.setMRT?.(previousMrt);
      }
    } catch (error) {
      this.failed = true;
      console.warn('[cloud-noise-cache] Using procedural fallback.', error);
      return false;
    }
    this.center = next;
    state.center.value.set(next.x, next.y);
    state.active.value = 1;
    PerfCounters.inc('cloudNoiseCacheBuilds');
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    try { this.quad.material.dispose(); } finally {
      if (owner === this) {
        owner = null;
        cloudNoiseCacheState.active.value = 0;
        this.target.dispose();
      }
    }
  }
}
