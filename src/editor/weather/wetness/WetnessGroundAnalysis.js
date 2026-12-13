import * as THREE from 'three/webgpu';
import { float, ivec2, textureLoad, uv, vec2, vec4 } from 'three/tsl';
import { RevisionedGroundAnalysis } from './RevisionedGroundAnalysis.js';
import { WETNESS_FIELD_METRES, WETNESS_FIELD_SIZE } from './wetnessField.js';

const SIZE = WETNESS_FIELD_SIZE;
const STEP = WETNESS_FIELD_METRES / (SIZE - 1);
const HOLLOW_RING = 3;

export function wetnessGroundTerms(ground, pixel) {
  const height = (dx, dz) => textureLoad(ground.texture,
    ivec2(pixel.x.add(dx).clamp(0, SIZE - 1), pixel.y.add(dz).clamp(0, SIZE - 1))).r;
  const here = height(0, 0);
  const gradient = vec2(height(1, 0).sub(height(-1, 0)), height(0, 1).sub(height(0, -1))).div(2 * STEP);
  const ring = HOLLOW_RING;
  const around = [[ring, 0], [-ring, 0], [0, ring], [0, -ring], [ring, ring], [-ring, ring], [ring, -ring], [-ring, -ring]]
    .reduce((sum, [dx, dz]) => sum.add(height(dx, dz)), float(0)).div(8);
  return { gradient, hollow: around.sub(here) };
}

/** RG: signed height gradient (m/m), B: ring mean minus center (m), A: 1. */
export function createWetnessGroundAnalysis(ground) {
  const target = new THREE.RenderTarget(SIZE, SIZE, {
    format: THREE.RGBAFormat, type: THREE.FloatType, colorSpace: THREE.NoColorSpace,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
  });
  target.texture.name = 'wetness-static-ground-analysis';
  const pixel = ivec2(uv().mul(SIZE).floor());
  const { gradient, hollow } = wetnessGroundTerms(ground, pixel);
  const material = new THREE.NodeMaterial();
  material.name = 'wetness-static-ground-analysis';
  material.fragmentNode = vec4(gradient, hollow, 1);
  material.toneMapped = false;
  material.depthTest = false;
  material.depthWrite = false;
  material.blending = THREE.NoBlending;
  return new RevisionedGroundAnalysis(target, new THREE.QuadMesh(material));
}
