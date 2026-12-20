// P2 TSL nodes: one-axis projection of a stable local frame, two-copy repetition
// control on the P1 planes and the textured-host composition. Mirrors surfaceSampling.js.
// Gradients and footprints are taken once, before any selection (no branches here).
import {
  clamp, cross, dFdx, dFdy, dot, float, floor, fract, max, mix, normalize, smoothstep, sqrt, step, texture, vec2, vec3,
} from 'three/tsl';

const FRAME_STEP = [0.7548776662466927, 0.5698402909980532];

/** sign() that maps 0 to +1, so a face always has a projection side. */
function sideOf(c) {
  return step(0, c).mul(2).sub(1);
}

/** Projection frame of the dominant geometric-normal axis (T: +Z for X faces, +X otherwise). */
export function projectionFrameNode(normal) {
  const a = normal.abs();
  const wx = step(a.y, a.x).mul(step(a.z, a.x));
  const wy = float(1).sub(wx).mul(step(a.z, a.y));
  const wz = float(1).sub(wx).sub(wy);
  const N = vec3(wx.mul(sideOf(normal.x)), wy.mul(sideOf(normal.y)), wz.mul(sideOf(normal.z)));
  const T = vec3(wy.add(wz), 0, wx);
  return { N, T, B: cross(N, T) };
}

/** Unit tangent normal from a packed RGBA8 xy pair. */
export function decodePlaneNormalNode(xy) {
  const n = xy.mul(2).sub(1);
  return vec3(n, sqrt(max(float(0), float(1).sub(dot(n, n)))));
}

/**
 * Sample one resident variant of the P1 planes in a stable local frame.
 * @param {{ planeA: *, planeB: *, mask: * }} resources DataArrayTextures and the mask DataTexture
 * @param {{ position: *, normal: * }} frame local metres and the unmodified geometric normal
 * @param {{ layer: *, invRepeat: *, weight: *, familyRoughness: * }} row per-row uniforms
 * @param {object} table resolveSurfaceTable result
 * @param {number} gainEncodeScale P1 gain packing scale
 */
export function sampleRealismSurfaceNode(resources, frame, row, table, gainEncodeScale) {
  const { T, B } = projectionFrameNode(frame.normal);
  const planar = vec2(dot(frame.position, T), dot(frame.position, B)).toVar();
  const uvBase = planar.mul(row.invRepeat).toVar();
  const gx = dFdx(uvBase);
  const gy = dFdy(uvBase);
  const footprint = max(dFdx(frame.position).length(), dFdy(frame.position).length());
  const n24 = texture(resources.mask, planar.div(table.macro.largeM)).r;
  const n7 = texture(resources.mask, planar.div(table.macro.smallM)).r;
  const { twoCopy } = table;
  const index = clamp(n24.mul(twoCopy.largeShare).add(n7.mul(1 - twoCopy.largeShare)), 0, 1).mul(twoCopy.frames).toVar();
  const a = floor(index);
  const offset = j => fract(vec2(...FRAME_STEP).mul(j));
  const uv0 = uvBase.add(offset(a));
  const uv1 = uvBase.add(offset(a.add(1)));
  const tap = (map, at) => texture(map, at).depth(row.layer).grad(gx, gy);
  const [a0, a1, b0, b1] = [tap(resources.planeA, uv0), tap(resources.planeA, uv1), tap(resources.planeB, uv0), tap(resources.planeB, uv1)];
  const s = smoothstep(0, 1, fract(index));
  const blend = clamp(s.add(a1.b.sub(a0.b).mul(twoCopy.heightBias * 4).mul(s).mul(float(1).sub(s))), 0, 1).toVar();
  const normal = normalize(mix(decodePlaneNormalNode(a0.xy), decodePlaneNormalNode(a1.xy), blend));
  const planeB = mix(b0, b1, blend);
  const macro = float(1).add(n24.sub(0.5).mul(table.macro.largeGain)).add(n7.sub(0.5).mul(table.macro.smallGain));
  const range = table.footprint.detailRange;
  const detail = float(1).sub(smoothstep(range[0], range[1], footprint.mul(row.invRepeat))).mul(row.weight);
  // Attenuated tangent detail: normalize(w*xy, z); its xy is the perturbation in the T,B frame.
  const tangent = normalize(vec3(normal.xy.mul(detail), normal.z));
  return {
    albedoScale: macro.mul(mix(float(1), planeB.r.mul(gainEncodeScale), row.weight)),
    roughnessDelta: planeB.g.sub(row.familyRoughness).mul(row.weight),
    occlusion: mix(float(1), planeB.a, row.weight),
    tangent,
    perturbation: T.mul(tangent.x).add(B.mul(tangent.y)),
    height: mix(a0.b, a1.b, blend),
  };
}
