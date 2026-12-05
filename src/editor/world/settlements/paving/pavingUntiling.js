import { dFdx, dFdy, floor, fract, mix, smoothstep, texture, vec2 } from 'three/tsl';
import { NOISE, planarNoise } from '../../../locations/materials/locationNoise.js';

/** Tiles one patch of the index noise spans: a laid frame holds for a few setts' repeats, then slides to another. */
export const UNTILE_PATCH_FREQUENCY = 0.23;
/** Frames the index runs through across the noise's spread (signed, about ±0.7): about a dozen distinct offsets. */
export const UNTILE_FRAMES = 9;

/** The R2 low-discrepancy step (plastic number): consecutive frames land as far apart on the tile as any can. */
const FRAME_STEP = Object.freeze([0.7548776662466927, 0.5698402909980532]);

/**
 * The uv offset of frame `index` — as the shader lays it.
 * Offsets only, never turns: the normal map's tangent frame stays valid, so relief
 * untiles with the colour.
 */
export function untileFrameOffset(index) {
  return FRAME_STEP.map((step) => step * index - Math.floor(step * index));
}

/**
 * Stochastic tiling for a photographed paving set (Quilez, "texture repetition",
 * technique 3). A world-noise index picks, patch by patch, which offset copy of
 * the set is laid; neighbouring patches cross-fade on the stones' own relief.
 * The repeat a street showed into the distance came from every sample — colour,
 * normals, occlusion — sitting on one frame; here all three share the same two
 * frames and weight, so nothing a viewer can see repeats on the tile.
 *
 * Gradients are the laid uv's, so the frame jumps never pick a wrong mip.
 *
 * @param {{ color: import('three').Texture, normal: import('three').Texture, arm: import('three').Texture }} set
 * @param {*} laid the paving uv node (metres / tileMetres)
 * @returns {{ color: *, normal: *, arm: * }} vec4 nodes
 */
export function untiledPavingSamples(set, laid) {
  const index = planarNoise(NOISE.patch, laid.mul(UNTILE_PATCH_FREQUENCY).add(1.3)).mul(UNTILE_FRAMES).toVar();
  const frame = floor(index);
  const frameUv = (i) => laid.add(fract(vec2(...FRAME_STEP).mul(i)));
  const [uvA, uvB] = [frameUv(frame).toVar(), frameUv(frame.add(1)).toVar()];
  const [gx, gy] = [dFdx(laid), dFdy(laid)];
  const tap = (map, at) => texture(map, at).grad(gx, gy);
  const [armA, armB] = [tap(set.arm, uvA), tap(set.arm, uvB)];
  const weight = smoothstep(0.2, 0.8, fract(index).add(armB.r.sub(armA.r).mul(0.6))).toVar();
  const blend = (map) => mix(tap(map, uvA), tap(map, uvB), weight);
  return {
    color: blend(set.color),
    normal: blend(set.normal),
    arm: mix(armA, armB, weight),
  };
}
