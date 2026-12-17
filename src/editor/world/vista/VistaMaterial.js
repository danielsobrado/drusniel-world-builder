import {
  attribute, cameraPosition, color, distance, mix, modelWorldMatrix, normalGeometry,
  normalViewGeometry, normalize, positionGeometry, smoothstep, varying, vec3, vec4,
} from 'three/tsl';
import { stormSnowCoverUniform } from '../../weather/storm/stormGroundUniforms.js';
import { snowLightUniforms } from '../../stylized/sky/skyLight.js';
import { FAR_GLACIER_ICE } from '../../materials/TerrainMaterialBakeFarColor.js';

export function vistaPosition(config) {
  const world = modelWorldMatrix.mul(vec4(positionGeometry, 1));
  const weight = smoothstep(config.fadeStartMeters, config.fadeEndMeters, distance(world.xz, cameraPosition.xz));
  const correction = attribute('vistaLift', 'float').mul(weight.sub(1));
  return positionGeometry.add(vec3(0, correction, 0));
}

/** The inner band reaches the identical outer surface at the shared row. */
export function vistaSurface(alpine, snowColor, config, outer) {
  const hold = smoothstep(0.56, 0.72, normalGeometry.y);
  const snow = attribute('snowCover', 'float').max(stormSnowCoverUniform).mul(hold);
  const ice = mix(color(snowColor), color(FAR_GLACIER_ICE), attribute('iceCover', 'float'));
  const shade = mix(vec3(1), snowLightUniforms.shadeTint, snowLightUniforms.shade);
  const ground = mix(attribute('color', 'vec3'), ice.mul(shade).mul(snowLightUniforms.brightness), snow);
  if (outer) return { color: ground, normal: normalViewGeometry };
  const t = varying(smoothstep(config.splitMeters - config.materialBlendMeters,
    config.splitMeters, positionGeometry.xz.length()));
  return { color: mix(alpine.color, ground, t), normal: normalize(mix(alpine.normal, normalViewGeometry, t)) };
}
