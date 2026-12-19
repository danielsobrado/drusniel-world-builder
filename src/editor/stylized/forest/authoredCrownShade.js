import { float, mix, vec3 } from 'three/tsl';
import { foliageCalibration } from './foliageCalibration.js';

/** Cool, deeper base to warm, light-catching top, as offsets from 1 at strength 1. */
function heightTone(normalizedHeight, base, top, strength) {
  return vec3(1).add(mix(vec3(...base), vec3(...top), normalizedHeight).mul(strength));
}

export function liveHeightRatio(height, target) {
  const grade = strength => heightTone(height, [-0.14, -0.08, -0.06], [0.04, 0.03, -0.04], strength);
  return grade(target).div(grade(foliageCalibration.crownHeightGrade).max(0.1));
}

/**
 * How a textured authored crown shades its graded leaf colour: palette
 * brightness, a gentle top-to-base warmth and a cooler shaded core. Near crowns
 * apply it per texel and proxies to their atlas's mean colour, so the LOD swap
 * keeps the crown's tone.
 */
export function shadeAuthoredCrown(color, { canopyGrade, brightness, normalizedHeight, visibility }) {
  const lit = color.mul(brightness);
  if (!canopyGrade) return lit;
  // `crownHeightGrade` scales the swing (1 = the 2026-11 tone).
  const heightGrade = heightTone(normalizedHeight, [-0.14, -0.08, -0.06], [0.04, 0.03, -0.04], foliageCalibration.crownHeightGrade);
  // The same visibility also dims AO, sky fill and direct sun; its albedo share is calibration.
  const coreGrade = mix(vec3(1), mix(vec3(0.84, 0.92, 0.93), vec3(1, 1, 1), visibility), foliageCalibration.crownCoreGrade);
  return lit.mul(heightGrade).mul(coreGrade);
}

/**
 * The crown's tone on a shrub, at `weight` (species × how much of a crown the plant
 * has; 0 leaves it as authored). Mostly hue: a shrub's foot and interior are
 * already darkened in its light paths (foot shade, AO, sun visibility), and
 * darkening the albedo there too drew black holes (2026-11-27). Near shrubs and
 * their proxies call it with the same height and visibility, so the swap keeps it.
 */
export function shadeUnderstoryVolume(color, { normalizedHeight, visibility, weight }) {
  if (!weight) return color;
  const strength = foliageCalibration.crownHeightGrade.mul(foliageCalibration.shrubVolumeGrade).mul(float(weight));
  const heightGrade = heightTone(normalizedHeight, [-0.06, -0.03, -0.005], [0.04, 0.032, -0.024], strength);
  // Cool interior at about constant luminance (Rec. 709 luma of the tint ≈ 0.99).
  const coreGrade = mix(vec3(1), mix(vec3(0.94, 1, 1.06), vec3(1), visibility), foliageCalibration.shrubVolumeGrade.mul(float(weight)).min(1));
  return color.mul(heightGrade).mul(coreGrade);
}
