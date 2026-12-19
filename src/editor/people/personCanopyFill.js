import { attribute, float } from 'three/tsl';
import { canopySkyTint } from '../stylized/forest/canopySkyFill.js';
import { foliageLight } from '../stylized/forest/foliageLight.js';
import { sampleWorldSurfaceContextAt } from '../stylized/worldSurfaceContext/WorldSurfaceContextState.js';

/** `foliageLight.fill` is the hemisphere's intensity × this (foliageLight.js): undo it for a lit body. */
const HEMISPHERE_FILL_SHARE = 0.35;

/**
 * Vegetation response V01 on outdoor people and animals (`world-people`): the sky part of
 * their hemisphere fill takes the canopy colour they stand under, like the floor beside them.
 *
 * Their body is lit by the scene's hemisphere light, so the filter is laid as the difference
 * between the filtered and the plain sky fill, `albedo · sky · intensity · skyward · (tint − 1)`.
 * It is sampled once per vertex at the actor's root (`place`), from the shared WSC window, so a
 * figure is one colour of shade, not a gradient up its legs. Returns null while V01 is off, and
 * the material keeps its graph. Interior residents use their own material and never call this.
 */
export function personCanopyFill(albedo, normal) {
  const root = attribute('place', 'vec4').xz;
  const tint = canopySkyTint(foliageLight, {
    canopy: sampleWorldSurfaceContextAt(root).canopy, family: 'people', xz: root, varyingLabel: 'personCanopySky',
  });
  if (!tint) return null;
  const skyward = normal.y.mul(0.5).add(0.5).clamp(0, 1);
  return albedo.mul(foliageLight.skyColor).mul(foliageLight.fill.div(HEMISPHERE_FILL_SHARE)).mul(skyward).mul(tint.sub(float(1)));
}
