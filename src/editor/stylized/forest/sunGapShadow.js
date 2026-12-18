import { float, positionWorld, step } from 'three/tsl';
import { sampleWscCanopyColour } from '../worldSurfaceContext/WscCanopyCompanion.js';
import { foliageLight } from './foliageLight.js';
import { sunGapSample } from './sunGapField.js';
import { markVegetationResponseConsumer, vegetationResponseEnabled } from './vegetationResponse.js';

/** Bilinear permission below this is a footprint that is not fully certified: treated as zero. */
const FULLY_CLEAR = 0.999;

/**
 * V02 terms for the shared leaf-shadow wrapper, or null while V02 is off (the wrapper then
 * builds its original graph). `sample` is where the moving gap noise is read; `motion` fades
 * motion and gap opening by sun height and overcast; `permit` is 1 only where the companion
 * certifies the projected floor point open to the sun (no animated offset), else 0, which the
 * wrapper turns into the raw solid shadow.
 *
 * Height is world metres over the WSC floor where the receiver has a WSC sample, else 0
 * (terrain, and the meadow, whose canopy is its own map).
 */
export function sunGapShadowTerms(groundContact, { family }) {
  if (!vegetationResponseEnabled('V02')) return null;
  markVegetationResponseConsumer('V02', family);
  const heightMetres = groundContact.height ? positionWorld.y.sub(groundContact.height) : float(0);
  const { projected, sample, motion } = sunGapSample(foliageLight, { heightMetres });
  const companion = sampleWscCanopyColour(projected);
  const permit = step(FULLY_CLEAR, companion.permission).mul(step(FULLY_CLEAR, companion.windowInside));
  return { sample, motion, permit };
}
