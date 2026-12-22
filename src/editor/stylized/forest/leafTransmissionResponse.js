import { float, mix } from 'three/tsl';
import { markVegetationResponseConsumer, vegetationResponseEnabled, vegetationResponseUniform } from './vegetationResponse.js';

/**
 * Vegetation response V03: directional leaf transmission by response class
 * (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md).
 *
 * A response class scales the transmission a material already resolved; it never replaces
 * authored thickness, absorption or tint. The class comes from the optical profile's
 * `responseClass` when authored, else from the plant family (conifer → needle, fern → fern),
 * else mature broadleaf. The gain is
 *
 *   gain = familyGain · mix(mature, young, growth) · mix(1, dry, dryness) · mix(1, wet, wetness)
 *
 * and snow takes the gain back to 1 before the existing snow response. The lighting model
 * applies it once (`FoliageNodeMaterial`, `MeadowMaterial`), so a material never multiplies
 * `leafTransmission` twice and the thickness path keeps one fraction for reflection and
 * transmission alike.
 */
export const LEAF_RESPONSE_CLASSES = Object.freeze(['broadleaf', 'needle', 'fern']);

/** Explicit class, then family, then mature broadleaf. */
export function resolveLeafResponseClass({ responseClass = null, family = null } = {}) {
  if (responseClass !== null && responseClass !== undefined) {
    if (!LEAF_RESPONSE_CLASSES.includes(responseClass)) throw new Error(`Unknown leaf response class ${responseClass}.`);
    return responseClass;
  }
  if (family === 'conifer' || family === 'needle') return 'needle';
  if (family === 'fern') return 'fern';
  return 'broadleaf';
}

const familyGainOf = (optics, responseClass) => (responseClass === 'needle' ? optics.needle
  : responseClass === 'fern' ? optics.fern : 1);

const lerp = (a, b, t) => a + (b - a) * t;
const unit = (value) => Math.min(1, Math.max(0, value));

/** CPU reference of the gain, for tests and the energy check. */
export function leafTransmissionGainCpu(optics, responseClass, { growth = 0, dryness = 0, wetness = 0, snow = 0 } = {}) {
  const gain = familyGainOf(optics, responseClass)
    * lerp(optics.mature, optics.young, unit(growth))
    * lerp(1, optics.dry, unit(dryness))
    * lerp(1, optics.wet, unit(wetness));
  return lerp(gain, 1, unit(snow));
}

/** The adjusted transmission fraction: saturate(existing · gain). */
export function leafTransmissionCpu(existing, gain) {
  return unit(existing * gain);
}

/**
 * Shader gain for one material, or null while V03 is off (the material then keeps its graph).
 * Inputs are the material's existing masks; omitted ones are zero. Snow is applied by the
 * lighting model, which owns the snow node.
 */
export function leafTransmissionGainNode(responseClass, { growth = null, dryness = null, wetness = null, family }) {
  if (!vegetationResponseEnabled('V03')) return null;
  markVegetationResponseConsumer('V03', family);
  const optics = (key) => vegetationResponseUniform(`optics.${key}`);
  let gain = responseClass === 'needle' ? optics('needle') : responseClass === 'fern' ? optics('fern') : float(1);
  gain = gain.mul(growth ? mix(optics('mature'), optics('young'), growth.clamp(0, 1)) : optics('mature'));
  if (dryness) gain = gain.mul(mix(float(1), optics('dry'), dryness.clamp(0, 1)));
  if (wetness) gain = gain.mul(mix(float(1), optics('wet'), wetness.clamp(0, 1)));
  return gain;
}

/** Sets the gain on a foliage material; a no-op while V03 is off. */
export function applyLeafTransmissionResponse(material, responseClass, inputs) {
  if (material.foliageTransmissionGainNode) return material;
  const gain = leafTransmissionGainNode(responseClass, inputs);
  if (gain) material.foliageTransmissionGainNode = gain;
  return material;
}

/** Gain after snow: back to 1 on full snow, before the existing snow response. */
export function snowAdjustedGain(gain, snow) {
  return snow ? mix(gain, float(1), snow.clamp(0, 1)) : gain;
}
