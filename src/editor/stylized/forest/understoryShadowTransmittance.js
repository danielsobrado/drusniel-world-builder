import { dot, float, floor, mix, normalWorld, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { NOISE_WRAP_METRES, stylizedFbm2 } from '../StylizedNoiseNodes.js';
import { worldNoiseField } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';
import { foliageCalibration } from './foliageCalibration.js';
import { foliageLight } from './foliageLight.js';
import { applySunGapSolidReceiver, sunGapShadowTerms } from './sunGapShadow.js';

/** Canopy coverage thresholds over which understory leaf shadow transmittance ramps in. */
export const UNDERSTORY_SHADOW_CANOPY_MIN = 0.05;
export const UNDERSTORY_SHADOW_CANOPY_MAX = 0.35;
/** Transmittance inside a sunfleck: a crown gap lets most of the sun through. */
const SUN_FLECK_TRANSMITTANCE = 0.9;
/** Crown-gap blobs across one repeat of the shade layer's R (super-perlin-02), so `leafSunFleckScale` stays cycles per metre. */
const DAPPLE_FEATURES = 6;
/** Metres one repeat of the shade layer's leaf breakup (G, B) spans: leaf clusters of 20–30 cm. */
const LEAF_EDGE_METRES = 3;

/**
 * World XZ where the sun ray through this pixel meets the floor: a receiver `height` metres
 * above the floor reads the crown gap the floor beneath its shadow reads, so a shrub's
 * flecks line up with the ground's and none of them move with the camera.
 */
export function sunProjectedXZ(height = null) {
  if (!height) return positionWorld.xz;
  const sun = foliageLight.sunDirection;
  return positionWorld.xz.sub(sun.xz.div(sun.y.max(0.25)).mul(height));
}

function wrapXZ(xz) {
  return xz.sub(floor(xz.div(NOISE_WRAP_METRES).add(0.5)).mul(NOISE_WRAP_METRES));
}

/**
 * Sunflecks (0..1) over world XZ in metres: irregular crown gaps from the world-noise
 * shade layer (CC0 super-perlin), one tap, or the house value-noise fbm where a material
 * has no sampler for it (`noise` null). Thresholded so `leafSunFleckThreshold` sets the
 * share of the floor in flecks.
 */
export function sunFleckField(xz, { noise = null, scale = foliageCalibration.leafSunFleckScale } = {}) {
  const wrapped = wrapXZ(xz);
  const cutoff = foliageCalibration.leafSunFleckThreshold;
  const value = noise ? noise(wrapped.mul(scale.div(DAPPLE_FEATURES))).r : stylizedFbm2(wrapped.mul(scale));
  return smoothstep(cutoff.sub(0.14), cutoff.add(0.18), value);
}

/**
 * The shadow lookup moved up to `leafShadowEdge` metres along the surface by leaf-scale
 * noise, where `weight` (the known canopy) is: a crown shadow's edge breaks into leaf
 * clusters instead of PCF's smooth round rim, while its inside and outside read the same
 * texel as before. Kept in the receiver's tangent plane, so a slope does not shadow itself.
 */
export function leafEdgeShadowPosition(xz, noise, weight) {
  const breakup = noise(wrapXZ(xz).div(LEAF_EDGE_METRES)).gb.sub(0.5).mul(2);
  const offset = vec3(breakup.x, 0, breakup.y).mul(foliageCalibration.leafShadowEdge.mul(weight));
  return positionWorld.add(offset.sub(normalWorld.mul(dot(offset, normalWorld))));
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
 * field projected along the sun, so a closed floor and the plants on it are dappled
 * alike rather than one flat shadow; `leafShadowEdge` breaks the crown shadow's rim
 * into leaves. Both only where the canopy is known, so open ground is unchanged.
 *
 * Zero extra shadow passes or taps: one shared noise texture.
 *
 * @param {object} [options]
 * @param {object} [options.height] receiver height over the floor (m), for the sun projection
 * @param {Function|null} [options.noise] shade-layer sampler `(uv) => vec3`; null for none
 *   (a material without a sampler to spare: fbm flecks, no leafy edge)
 * @param {string} [options.family] receiver family, recorded when vegetation response V02 reads
 *   the moving gap field and the sun permission (`sunGapShadow.js`); V02 off leaves this graph as it was
 * @param {object|null} [options.receiverHeight] world metres above the receiver's own root, for
 *   receivers that know it (meadow blades and cards); read only by V02
 */
export function applyCanopyGatedLeafShadowTransmittance(material, groundContact = null, fleck = null, {
  height = null,
  noise = worldNoiseField(WORLD_NOISE_LAYERS.shade),
  family = 'ground',
  receiverHeight = null,
  outdoorSolid = false,
} = {}) {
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
    const moving = sunGapShadowTerms(groundContact, { family, receiverHeight });
    const xz = moving?.sample ?? sunProjectedXZ(height);
    let gap = (fleck ?? sunFleckField(xz, { noise })).mul(foliageCalibration.leafSunFleck);
    if (moving) gap = gap.mul(mix(float(1), moving.motion, moving.permit));
    effectiveTau = mix(tau, float(SUN_FLECK_TRANSMITTANCE), gap).mul(gate);
    // V02: newly added outdoor solid receivers (bark, rocks, exterior masonry) withhold all
    // transmission, extra shade depth and leafy edge breakup when uncertified. Existing
    // canopy-gated receivers (terrain, meadow, understory) keep their static breakup on
    // blocked texels and withhold only the V02 wind motion (already gated in `moving.sample`).
    if (moving && outdoorSolid) effectiveTau = effectiveTau.mul(moving.permit);
    // A closed crown shades deeper than the global shadow intensity allows for a wall or a
    // rock: between flecks the occlusion grows by `leafShadeDepth`, so flecks read as sun.
    // Only where the canopy is known: outside the WSC window the gate assumes forest, depth does not.
    let known = groundContact.validity ? underCanopy.mul(groundContact.validity.clamp(0, 1)) : underCanopy;
    if (moving && outdoorSolid) known = known.mul(moving.permit);
    depth = mix(float(1), foliageCalibration.leafShadeDepth, known.mul(gap.oneMinus()));
    if (noise && !material.receivedShadowPositionNode) material.receivedShadowPositionNode = leafEdgeShadowPosition(xz, noise, known);
  }
  const soften = (shadow) => float(1).sub(float(1).sub(shadow).mul(depth).min(1).mul(effectiveTau.oneMinus()));
  material.receivedShadowNode = (shadow) => (previous ? previous(soften(shadow)) : soften(shadow));
  material.userData.leafShadowTransmittance = true;
  material.userData.leafShadowCanopyGated = hasGate;
  return material;
}

/** V02 on bark, stones and exterior masonry; returns the material untouched while V02 is off. */
export function applySunGapOutdoorSolid(material, family) {
  return applySunGapSolidReceiver(material, applyCanopyGatedLeafShadowTransmittance, { family });
}
