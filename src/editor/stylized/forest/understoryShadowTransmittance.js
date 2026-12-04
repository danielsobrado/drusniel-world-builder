import { float, floor, mix, positionWorld, smoothstep } from 'three/tsl';
import { NOISE_WRAP_METRES, stylizedFbm2 } from '../StylizedNoiseNodes.js';
import { foliageCalibration } from './foliageCalibration.js';

/** Canopy coverage thresholds over which understory leaf shadow transmittance ramps in. */
export const UNDERSTORY_SHADOW_CANOPY_MIN = 0.05;
export const UNDERSTORY_SHADOW_CANOPY_MAX = 0.35;
/** Transmittance inside a sunfleck: a crown gap lets most of the sun through. */
const SUN_FLECK_TRANSMITTANCE = 0.9;

/**
 * Sparse sunflecks (0..1) over world XZ in metres: irregular crown gaps 0.3-0.8 m wide
 * over about a tenth of the floor, from the house value-noise fbm (wrapped so far-out
 * worlds keep float precision). Analytic, so the floor and every receiver on it agree.
 */
export function sunFleckField(xz, scale = foliageCalibration.leafSunFleckScale) {
  const wrapped = xz.sub(floor(xz.div(NOISE_WRAP_METRES).add(0.5)).mul(NOISE_WRAP_METRES));
  const cutoff = foliageCalibration.leafSunFleckThreshold;
  return smoothstep(cutoff, cutoff.add(0.06), stylizedFbm2(wrapped.mul(scale)));
}

/**
 * Canopy-gated leaf shadow transmittance for understory receivers.
 *
 * Inside a forest (`wsc.canopy >= 0.35`), understory keeps the full C2
 * `leafShadowTransmittance` lift so dappled tree shadows stay soft. In open
 * clearings or town squares (`wsc.canopy === 0`, e.g. inside a stone wall's or
 * building's shadow), effective transmittance drops to 0 so bushes sit in the
 * building's shadow alongside the grass instead of glowing. Outside the WSC
 * window (`wsc.validity === 0`), falls back cleanly to full transmittance.
 * A receiver with its own canopy map over all of it (terrain, meadow) passes
 * `{ canopy }` alone: that canopy is always valid.
 *
 * Under canopy, `leafSunFleck` spreads τ into sunflecks (crown gaps) over a world
 * field, so a closed floor is dappled rather than one flat shadow.
 *
 * Zero extra shadow passes, textures, or shader variants.
 */
export function applyCanopyGatedLeafShadowTransmittance(material, groundContact = null, fleck = null) {
  if (material.userData.leafShadowTransmittance) return material;
  const previous = material.receivedShadowNode;
  const tau = foliageCalibration.leafShadowTransmittance;
  let effectiveTau = tau;
  let depth = float(1);
  const hasGate = Boolean(groundContact?.canopy);
  if (hasGate) {
    const underCanopy = smoothstep(
      UNDERSTORY_SHADOW_CANOPY_MIN,
      UNDERSTORY_SHADOW_CANOPY_MAX,
      groundContact.canopy,
    );
    const gate = groundContact.validity
      ? mix(float(1), underCanopy, groundContact.validity.clamp(0, 1))
      : underCanopy;
    const gap = (fleck ?? sunFleckField(positionWorld.xz)).mul(foliageCalibration.leafSunFleck);
    effectiveTau = mix(tau, float(SUN_FLECK_TRANSMITTANCE), gap).mul(gate);
    // A closed crown shades deeper than the global shadow intensity allows for a wall or a
    // rock: between flecks the occlusion grows by `leafShadeDepth`, so flecks read as sun.
    // Only where the canopy is known: outside the WSC window the gate assumes forest, depth does not.
    const known = groundContact.validity ? underCanopy.mul(groundContact.validity.clamp(0, 1)) : underCanopy;
    depth = mix(float(1), foliageCalibration.leafShadeDepth, known.mul(gap.oneMinus()));
  }
  const soften = (shadow) => float(1).sub(float(1).sub(shadow).mul(depth).min(1).mul(effectiveTau.oneMinus()));
  material.receivedShadowNode = (shadow) => (previous ? previous(soften(shadow)) : soften(shadow));
  material.userData.leafShadowTransmittance = true;
  material.userData.leafShadowCanopyGated = hasGate;
  return material;
}
