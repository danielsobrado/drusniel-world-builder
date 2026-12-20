import { float, positionWorld, step } from 'three/tsl';
import { sampleWscCanopyColour } from '../worldSurfaceContext/WscCanopyCompanion.js';
import { sampleWorldSurfaceContextAt } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import { foliageLight } from './foliageLight.js';
import { sunGapSample } from './sunGapField.js';
import { markVegetationResponseConsumer, vegetationResponseEnabled } from './vegetationResponse.js';

/** Reject the window transition band and any uncertified footprint. */
const FULLY_CLEAR = 0.999;

/**
 * V02 terms for the shared leaf-shadow wrapper, or null while V02 is off (the wrapper then
 * builds its original graph). `sample` is where the gap noise is read: moving with regional
 * wind where `permit` is 1, and held stationary at the projected floor point where `permit`
 * is 0. `motion` fades motion and gap opening by sun height and overcast; `permit` is 1 only
 * where the companion certifies the projected floor point open to the sun (no animated
 * offset), else 0. Existing canopy-gated receivers keep their static breakup at `permit = 0`,
 * while newly added outdoor solid receivers (`outdoorSolid: true`) withhold transmission,
 * extra shade depth and leafy shadow edges unless certified.
 *
 * Height is world metres above the receiver's ground: `receiverHeight` where the receiver knows
 * its own root (a deformed blade minus its transformed root), else the world position over the
 * WSC floor where it has a WSC sample, else 0 (terrain).
 */
export function sunGapShadowTerms(groundContact, { family, receiverHeight = null }) {
  if (!vegetationResponseEnabled('V02')) return null;
  markVegetationResponseConsumer('V02', family);
  const heightMetres = receiverHeight
    ?? (groundContact.height ? positionWorld.y.sub(groundContact.height) : float(0));
  const { projected, staticSample, offset, motion } = sunGapSample(foliageLight, { heightMetres });
  const companion = sampleWscCanopyColour(projected);
  const valid = groundContact.validity ?? float(1);
  const permit = step(FULLY_CLEAR, companion.permission).mul(step(FULLY_CLEAR, companion.windowInside))
    .mul(step(FULLY_CLEAR, valid));
  const sample = staticSample.add(offset.mul(permit));
  return { sample, motion, permit };
}

/**
 * V02 for rigid outdoor receivers that had no leaf-filtered shadow before: lower bark, stones
 * and exterior masonry (plan V02 step 5). Their gate, validity and ground height come from the
 * WSC sample at the fragment, so outside valid data the canopy gate is closed and nothing
 * changes. While V02 is off the material is returned untouched, so the `off` graph is BASE's.
 * Never call it for interior materials: a room has no canopy gaps.
 *
 * `apply` is the shared wrapper (`applyCanopyGatedLeafShadowTransmittance`), passed in to keep
 * this module free of a cycle with it.
 */
export function applySunGapSolidReceiver(material, apply, { family }) {
  if (!vegetationResponseEnabled('V02') || material.userData.leafShadowTransmittance) return material;
  const sample = sampleWorldSurfaceContextAt(positionWorld.xz);
  return apply(
    material,
    { canopy: sample.canopy, validity: sample.validity, height: sample.height },
    null,
    { family, outdoorSolid: true },
  );
}
