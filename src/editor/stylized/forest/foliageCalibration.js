import { float } from 'three/tsl';
import { frameUniform as uniform } from '../../../render/FrameUniforms.js';
import {
  BASELINE_FOLIAGE_CALIBRATION,
  FOLIAGE_CALIBRATION_KEYS,
  resolveFoliageCalibration,
  validateFoliageCalibration,
} from './foliageCalibrationParameters.js';

/**
 * One frame uniform per calibration key, read by near crowns, proxies, the impostor
 * bake and the understory alike, so the vegetation lab sweeps them in one warm
 * session without recompiling. Values come from the config at startup; a lab
 * override (absolute values) wins until cleared.
 */
export const foliageCalibration = Object.freeze(Object.fromEntries(
  FOLIAGE_CALIBRATION_KEYS.map(key => [key, uniform(BASELINE_FOLIAGE_CALIBRATION[key])]),
));

/**
 * The configured leaf sky fill as a share of its baseline, for layers that carry their
 * own fill term (the meadow's blades and cards): one knob lifts grass, shrubs and crowns
 * together (look bible rule 8). At 1.32 crowns and shrubs took 1.5x and grass none.
 */
export const leafSkyFillShare = foliageCalibration.leafSkyFill.div(BASELINE_FOLIAGE_CALIBRATION.leafSkyFill);

let configured = BASELINE_FOLIAGE_CALIBRATION;
let labOverride = null;

function publish() {
  for (const key of FOLIAGE_CALIBRATION_KEYS) foliageCalibration[key].value = labOverride?.[key] ?? configured[key];
}

/** Production values, once at startup. */
export function configureFoliageCalibration(source) {
  configured = resolveFoliageCalibration(source);
  publish();
  return configured;
}

/** QA-only absolute values over the configured calibration; null restores it. */
export function setFoliageCalibrationOverride(values = null) {
  labOverride = values === null ? null : Object.freeze(validateFoliageCalibration(values, 'foliage calibration override'));
  publish();
}

export function foliageCalibrationState() {
  return {
    configured: { ...configured },
    override: labOverride ? { ...labOverride } : null,
    active: Object.fromEntries(FOLIAGE_CALIBRATION_KEYS.map(key => [key, foliageCalibration[key].value])),
  };
}

/**
 * Leaves are not opaque occluders: a foliage receiver keeps a share of the sun its
 * shadow map blocks, `s + τ(1 - s)`. Applied to the raw shadow-map term, inside any
 * earlier wrapper (cloud shadow multiplies after it), so cloud-blocked sun never
 * leaks. No extra shadow sample; τ = 0 is the plain shadow.
 */
export function applyLeafShadowTransmittance(material) {
  if (material.userData.leafShadowTransmittance) return material;
  const previous = material.receivedShadowNode;
  const tau = foliageCalibration.leafShadowTransmittance;
  const soften = shadow => float(1).sub(float(1).sub(shadow).mul(tau.oneMinus()));
  material.receivedShadowNode = shadow => (previous ? previous(soften(shadow)) : soften(shadow));
  material.userData.leafShadowTransmittance = true;
  return material;
}
