import {
  attribute, color as hex, dot, float, fract, mix, normalWorldGeometry, positionGeometry, smoothstep, vec3,
} from 'three/tsl';
import { worldNoiseField } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';
import { publishCoatCoverage } from '../surfaceCoatings/CoatCoverage.js';
import { coatDetailFade } from '../../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { surfaceCoatings } from '../surfaceCoatings/SurfaceCoatingConfig.js';
import { surfaceCharacter } from './SurfaceCharacterConfig.js';

/** A dying leaf's pigment, as shares of the leaf's own brightness. */
const YELLOWED = Object.freeze([1.62, 1.18, 0.42]);
const BROWNED = Object.freeze([1.22, 0.78, 0.44]);
const SPOT = Object.freeze([0.5, 0.36, 0.22]);
const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);
/** How far one leaf's tone strays from its neighbour's, and a whole plant's from the next one's. */
const LEAF_TONE = 0.16;
const PLANT_TONE = 0.2;
const SUNNY_TINT = Object.freeze([1.12, 1.03, 0.72]);
const DEEP_TINT = Object.freeze([0.86, 0.97, 1.02]);
/** Repeats of the micro noise a metre of plant spans: spots a few millimetres wide. */
const SPOTS_PER_METRE = 1.9;

/** Independent 0..1 rolls from the plant's stable dither seed. */
function rolls() {
  const seed = attribute('instanceDither', 'vec3').y;
  return { health: fract(seed.mul(37.71).add(0.13)), damp: fract(seed.mul(91.17).add(0.57)), foot: fract(seed.mul(17.93).add(0.31)) };
}

/** A few plants carry most of it: 0.2 on the healthiest, 1.7 on the worst sixth. */
export const plantShare = (roll) => roll.mul(0.5).add(0.2).add(smoothstep(0.78, 0.92, roll));

/**
 * One plant's own state, laid over its graded pigment and beneath its soil
 * collar and snow: old leaves yellow low and inside the crown first, blemishes
 * spot them, and moss creeps up woody stems. `leaf` is 1 on foliage, 0 on wood.
 *
 * @returns {import('three/tsl').Node} the coloured surface, unchanged when off
 */
export function applyUnderstoryCharacter(material, { color, leaf, height, visibility = float(1) }) {
  const settings = surfaceCharacter();
  if (!settings.enabled) return color;
  const roll = rolls();
  let result = color;
  const luma = dot(color, vec3(...LUMA));
  const spotted = settings.blemishes > 0;
  // In the plant's own space, so spots do not swim as it sways.
  const micro = spotted
    ? worldNoiseField(WORLD_NOISE_LAYERS.micro)(positionGeometry.xz.add(positionGeometry.y.mul(0.63)).mul(SPOTS_PER_METRE)) : null;

  if (settings.dryLeaves > 0) {
    // Young leaves are paler and yellower than old ones, and no two plants stand in the same light.
    const cell = positionGeometry.x.mul(17.3).sin().add(positionGeometry.z.mul(19.7).add(positionGeometry.y.mul(5.1)).sin())
      .add(positionGeometry.y.mul(14.9).add(roll.damp.mul(30)).sin()).div(3);
    const tone = cell.mul(LEAF_TONE).add(roll.damp.sub(0.5).mul(PLANT_TONE)).mul(leaf);
    result = result.mul(tone.add(1)).mul(mix(vec3(...DEEP_TINT), vec3(...SUNNY_TINT), tone.mul(2).add(0.5).clamp(0, 1)).sub(1).mul(leaf).add(1));
    // The oldest leaves are the low, shaded ones; a broad wave keeps it to some branches.
    const old = smoothstep(0.1, 0.95, height).oneMinus().mul(0.6).add(visibility.oneMinus().mul(0.4)).clamp(0, 1);
    const branch = positionGeometry.x.mul(5.3).add(positionGeometry.z.mul(4.1)).add(positionGeometry.y.mul(3.7))
      .add(roll.health.mul(40)).sin().mul(0.5).add(0.5);
    const dry = plantShare(roll.health).mul(settings.dryLeaves).mul(old.mul(0.75).add(0.25))
      .mul(smoothstep(0.35, 0.85, branch)).mul(leaf).clamp(0, 0.85);
    const withered = vec3(luma).mul(mix(vec3(...YELLOWED), vec3(...BROWNED), smoothstep(0.3, 0.8, dry)));
    result = mix(result, withered, dry);
  }
  if (spotted) {
    const spots = smoothstep(0.62, 0.78, micro.g).mul(plantShare(roll.health)).mul(settings.blemishes)
      .mul(coatDetailFade(surfaceCoatings().detail)).mul(leaf).clamp(0, 0.7);
    result = mix(result, result.mul(vec3(...SPOT)), spots);
  }
  if (settings.stemMoss > 0) {
    const { palette } = surfaceCoatings().moss;
    const low = smoothstep(0.08, 0.7, height).oneMinus();
    const upward = normalWorldGeometry.y.mul(0.35).add(0.65).max(0.2);
    const moss = plantShare(roll.damp).add(0.25).mul(settings.stemMoss).mul(low).mul(upward).mul(leaf.oneMinus()).clamp(0, 0.9);
    result = mix(result, mix(hex(palette.dark), hex(palette.light), roll.damp).mul(luma.mul(1.2).add(0.6)), moss);
    publishCoatCoverage(material, { moss });
  }
  return result;
}

/** How high this plant's soil collar reaches, as a share of its family's; null when off. */
export function plantCollarScale() {
  return surfaceCharacter().enabled ? plantShare(rolls().foot).mul(0.55).add(0.65) : null;
}

/** A log's or stump's moss and lichen against the average one; null when off. */
export function deadwoodCharacter() {
  if (!surfaceCharacter().enabled) return null;
  const roll = rolls();
  return { moss: plantShare(roll.damp).mul(0.9).add(0.4), lichen: plantShare(roll.health).mul(0.9).add(0.4) };
}
