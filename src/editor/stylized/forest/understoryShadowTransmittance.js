import { float, mix, smoothstep } from 'three/tsl';
import { foliageCalibration } from './foliageCalibration.js';

/** Canopy coverage thresholds over which understory leaf shadow transmittance ramps in. */
export const UNDERSTORY_SHADOW_CANOPY_MIN = 0.05;
export const UNDERSTORY_SHADOW_CANOPY_MAX = 0.35;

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
 * Zero extra shadow passes, textures, or shader variants.
 */
export function applyCanopyGatedLeafShadowTransmittance(material, groundContact = null) {
  if (material.userData.leafShadowTransmittance) return material;
  const previous = material.receivedShadowNode;
  const tau = foliageCalibration.leafShadowTransmittance;
  let effectiveTau = tau;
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
    effectiveTau = tau.mul(gate);
  }
  const soften = (shadow) => float(1).sub(float(1).sub(shadow).mul(effectiveTau.oneMinus()));
  material.receivedShadowNode = (shadow) => (previous ? previous(soften(shadow)) : soften(shadow));
  material.userData.leafShadowTransmittance = true;
  material.userData.leafShadowCanopyGated = hasGate;
  return material;
}
