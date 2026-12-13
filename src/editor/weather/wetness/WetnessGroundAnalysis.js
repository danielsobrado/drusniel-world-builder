import { float, ivec2, textureLoad, uv, vec2, vec4 } from 'three/tsl';
import { createStaticGroundAnalysis } from '../ground/createStaticGroundAnalysis.js';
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
  const pixel = ivec2(uv().mul(SIZE).floor());
  const { gradient, hollow } = wetnessGroundTerms(ground, pixel);
  return createStaticGroundAnalysis('wetness-static-ground-analysis', SIZE, vec4(gradient, hollow, 1));
}
