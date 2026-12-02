import { mix, vec3 } from 'three/tsl';
import { foliageCalibration } from './foliageCalibration.js';

/**
 * How a textured authored crown shades its graded leaf colour: palette
 * brightness, a gentle top-to-base warmth and a cooler shaded core. Near crowns
 * apply it per texel and proxies to their atlas's mean colour, so the LOD swap
 * keeps the crown's tone.
 */
export function shadeAuthoredCrown(color, { canopyGrade, brightness, normalizedHeight, visibility }) {
  const lit = color.mul(brightness);
  if (!canopyGrade) return lit;
  // Cool, deeper base to warm, light-catching top; `crownHeightGrade` scales the swing (1 = the 2026-11 tone).
  const heightGrade = vec3(1).add(
    mix(vec3(-0.14, -0.08, -0.06), vec3(0.04, 0.03, -0.04), normalizedHeight).mul(foliageCalibration.crownHeightGrade),
  );
  // The same visibility also dims AO, sky fill and direct sun; its albedo share is calibration.
  const coreGrade = mix(vec3(1), mix(vec3(0.84, 0.92, 0.93), vec3(1, 1, 1), visibility), foliageCalibration.crownCoreGrade);
  return lit.mul(heightGrade).mul(coreGrade);
}
