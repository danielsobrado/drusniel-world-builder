import { float, max, positionWorld, varying, vec3 } from 'three/tsl';
import { stormLevelUniform, stormSnowCoverUniform } from '../../weather/storm/stormGroundUniforms.js';
import { sampleWscCanopyColour } from '../worldSurfaceContext/WscCanopyCompanion.js';
import { canopyFilter } from './canopyFill.js';
import { markVegetationResponseConsumer, vegetationResponseEnabled, vegetationResponseUniform } from './vegetationResponse.js';

/**
 * V01's one entry point for receivers: the per-channel factor that turns the shared sky
 * colour into the canopy-filtered one at this point (`canopyFill.js`). The filter scales
 * with S, so a ratio on the sky colour equals filtering the full irradiance. Returns null
 * while V01 is off, and the caller keeps its original graph.
 *
 * `canopy` is the receiver's validity-weighted canopy (its WSC sample or terrain forest
 * floor); it is further masked by the WSC window. `overcast` is the eased storm level and
 * `snow` the laid storm snow, the existing normalised climate values. Outdoor receivers only:
 * interiors never call this.
 *
 * @param {{skyColor: object, sunDirection: object}} sky the shared foliage light uniforms
 * @param {{canopy: object, family: string, xz?: object, varyingLabel?: string | null}} options
 */
export function canopySkyTint(sky, { canopy, family, xz = positionWorld.xz, varyingLabel = null }) {
  if (!vegetationResponseEnabled('V01')) return null;
  markVegetationResponseConsumer('V01', family);
  const C = sampleWscCanopyColour(xz);
  const controls = Object.fromEntries(['share', 'minCanopy', 'fullCanopy', 'maxChannelShift', 'overcastScale']
    .map(key => [key, vegetationResponseUniform(`sky.${key}`)]));
  const S = sky.skyColor;
  const filtered = canopyFilter(S, C.colour, {
    canopy: canopy.clamp(0, 1).mul(C.windowInside),
    sunY: sky.sunDirection.y,
    overcast: stormLevelUniform.clamp(0, 1),
    snow: stormSnowCoverUniform.clamp(0, 1),
    outdoor: float(1),
  }, controls);
  const tint = filtered.div(max(S, vec3(1e-5)));
  return varyingLabel ? varying(tint, varyingLabel) : tint;
}
