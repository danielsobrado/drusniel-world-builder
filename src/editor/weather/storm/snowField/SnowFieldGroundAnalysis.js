import { clamp, uv, vec2, vec4 } from 'three/tsl';
import { createStaticGroundAnalysis } from '../../ground/createStaticGroundAnalysis.js';

/** Laplacian (1/m) that counts as a full hollow or crest. */
const HOLLOW_PER_LAPLACIAN = 10;

/** Same cell-centred, clamped height stencil as the dynamic storm field. */
export function snowFieldGroundTerms(ground, render, texel) {
  const height = (dx, dz) => ground.heightNode(render.x.add(dx), render.y.add(dz));
  const centre = height(0, 0);
  const east = height(texel, 0), west = height(-texel, 0);
  const north = height(0, texel), south = height(0, -texel);
  const gradient = vec2(east.sub(west), north.sub(south)).div(2 * texel);
  const laplacian = east.add(west).add(north).add(south).sub(centre.mul(4)).div(texel * texel);
  return { gradient, hollow: clamp(laplacian.mul(HOLLOW_PER_LAPLACIAN), -1, 1) };
}

/** RG: signed gradient (m/m), B: clamped hollow factor, A: 1. */
export function createSnowFieldGroundAnalysis(ground, windowCenter, config) {
  const texel = config.windowMetres / config.resolution;
  const local = uv().sub(0.5).mul(config.windowMetres);
  const { gradient, hollow } = snowFieldGroundTerms(ground, windowCenter.add(local), texel);
  return createStaticGroundAnalysis('snow-sand-static-ground-analysis', config.resolution, vec4(gradient, hollow, 1));
}
