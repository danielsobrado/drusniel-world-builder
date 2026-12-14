import { float, fract, mix, oneMinus, smoothstep, vec2, vec3 } from 'three/tsl';

const MAX_HALF_BEND = 1.18;
const DETAIL_START = 6;
const DETAIL_END = 14;

export function meadowBladeDetail(distance) {
  return oneMinus(smoothstep(DETAIL_START, DETAIL_END, distance));
}

// The wind phase is spatially smooth. Mix in the stem's baked facing for individual growth.
export function meadowBladeSeeds(blade) {
  const facing = blade.rotation;
  return {
    taper: fract(facing.x.mul(3.79).add(facing.y.mul(1.71)).add(blade.variation)),
    curve: fract(facing.y.mul(4.13).sub(facing.x.mul(2.37)).add(blade.phase)),
  };
}

/** Turn the width axis and shading frame together. The input pair is (sin, cos). */
export function meadowRibbonRotation(rotation, ratio, turn) {
  const twist = turn.mul(ratio).mul(ratio);
  return rotation.add(vec2(rotation.y, rotation.x.negate()).mul(twist)).normalize();
}

/**
 * Rest and wind turn one centreline. For half-angle a the chord of a unit
 * circular arc is sinc(a), pointing a radians from vertical. The bounded
 * polynomial stays finite through zero and avoids four per-vertex trig calls.
 */
export function meadowBladeArc(bend, power, length) {
  const limited = bend.mul(float(MAX_HALF_BEND).div(bend.length().max(MAX_HALF_BEND)));
  const axis = limited.mul(power);
  const a2 = axis.dot(axis);
  const sinc = oneMinus(a2.mul(float(1 / 6).sub(a2.mul(float(1 / 120).sub(a2.div(5040))))));
  const cosine = oneMinus(a2.mul(float(1 / 2).sub(a2.mul(float(1 / 24).sub(a2.div(720))))));
  const horizontal = axis.mul(sinc);
  return vec3(horizontal.x, cosine, horizontal.y).mul(length.mul(sinc));
}

/** Soft folded faces and a narrow midrib, fading before the coarse LODs. */
export function meadowBladeRelief(side, height, detail, strength) {
  const fold = side.mul(6).clamp(-1, 1);
  const vein = oneMinus(smoothstep(0, 0.21, side.abs()));
  const relief = fold.mul(0.13).add(vein.mul(0.18)).sub(side.abs().mul(0.06));
  const reach = detail.mul(smoothstep(0, 0.25, height)).mul(oneMinus(smoothstep(0.75, 1, height)));
  return mix(float(1), relief.add(1), reach.mul(strength));
}
