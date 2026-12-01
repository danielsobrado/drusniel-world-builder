import { color as colorNode, dot, mix, smoothstep, vec3 } from 'three/tsl';
import { foliageCalibration } from './foliageCalibration.js';

const LUMA = vec3(0.2126, 0.7152, 0.0722);

/**
 * grass-test's canopy grade (`AdventurePalette.adventureCanopyColor`): an
 * authored leaf texture is re-coloured by its own luminance onto one shade→light
 * ramp, so every textured crown — gold, silver or green at the source — reads as
 * the same lit green canopy, while the darkest texels (branch detail painted into
 * the cards) keep their own colour. Its defaults are the donor's shipped
 * `canopyShadow`/`canopyLight`/`canopyTint`.
 *
 * Only textured authored crowns are graded: palette-painted crowns already take
 * their biome's hue, and vertex-painted ones (the alpine conifers' settled snow)
 * carry colour a ramp would erase.
 */
export const DEFAULT_CANOPY_GRADE = Object.freeze({
  enabled: true,
  // Grounded olive-forest shadow and warm sunlit canopy green aligned with the
  // meadow sward, understory, and town palette rather than high-chroma pastel cutouts.
  shadow: '#265840',
  light: '#8ca358',
  tint: 0.9,
  // The ramp's response (exposure, curve, pigment) is live calibration, shared
  // with the impostor bake: foliageCalibration.js `canopy*`. Our KTX2 leaf atlases
  // average ~0.12 linear luminance, so the exposure gain (3.2) spreads leaf
  // sprays across shadow, mid and lit tones instead of parking them on the shadow.
});

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** @param {object | undefined} source `stylizedSurface.trees.canopyGrade` */
export function resolveCanopyGrade(source) {
  if (source?.enabled === false) return null;
  const grade = { ...DEFAULT_CANOPY_GRADE, ...(source ?? {}) };
  for (const key of ['shadow', 'light']) {
    if (typeof grade[key] !== 'string' || !HEX_COLOR.test(grade[key])) {
      throw new Error(`Invalid editor configuration: stylizedSurface.trees.canopyGrade.${key} must be a #rrggbb colour.`);
    }
  }
  if (!Number.isFinite(grade.tint) || grade.tint < 0 || grade.tint > 1) {
    throw new Error('Invalid editor configuration: stylizedSurface.trees.canopyGrade.tint must be in [0, 1].');
  }
  if ('exposure' in grade) {
    throw new Error('Invalid editor configuration: stylizedSurface.trees.canopyGrade.exposure moved to trees.foliageCalibration.canopyExposure.');
  }
  return grade;
}

/**
 * @param {object} sample vec3 leaf colour from the authored texture
 * @param {object | null} grade resolveCanopyGrade()
 */
export function gradeCanopy(sample, grade) {
  if (!grade) return sample;
  const luminance = dot(sample, LUMA);
  // Preserve organic spray depth (0.18..0.90) so leaf clusters hold texture without harsh speckle.
  const texRamp = smoothstep(0.03, foliageCalibration.canopyCurve, luminance.mul(foliageCalibration.canopyExposure))
    .mul(0.72).add(0.18);
  const ramp = mix(colorNode(grade.shadow), colorNode(grade.light), texRamp);
  // The texel's own hue at the ramp's value: luminance follows the ramp, chroma the
  // leaf. Capped at 1 so a saturated blue texel cannot blow out; 0 is the plain ramp.
  const pigment = sample.mul(dot(ramp, LUMA).div(luminance.max(1e-4))).min(vec3(1));
  const graded = mix(ramp, pigment, foliageCalibration.canopyPigment);
  // The dark-texel guard stays on the raw luminance: painted branch detail keeps its colour.
  return mix(sample, graded, smoothstep(0.025, 0.14, luminance).mul(grade.tint));
}
