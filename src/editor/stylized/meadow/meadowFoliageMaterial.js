import { finish, grass } from '../../../config/VisualFinish.js';
import * as THREE from 'three/webgpu';
import { diffuseColor, float, mix, positionViewDirection, smoothstep, vec3 } from 'three/tsl';
import { grassGustSheenUniforms } from '../ambient/GrassGustSheen.js';
import { foliageMaterialClass } from '../forest/FoliageNodeMaterial.js';
import { leafTransmissionShare } from '../forest/foliageLight.js';
import { leafTransmissionGainNode } from '../forest/leafTransmissionResponse.js';
import { foliageVisualUniforms } from '../forest/FoliageVisualUniforms.js';
import { settlementDusk } from '../../world/settlements/view/SettlementDusk.js';

export const GRASS_WRAP = 0.54;

/** Directional light already includes cloud and shadow-map attenuation. */
export function meadowSunLight(light, facing, albedo, transmission, power, sheen) {
  const through = facing.max(0).pow(power).mul(transmission);
  const lit = finish.meadow ? albedo.mul(vec3(...grass.lab.glow)) : albedo;
  return lit.mul(through).add(sheen).mul(light).mul(1 / Math.PI);
}

class MeadowMaterial extends foliageMaterialClass(THREE.MeshStandardNodeMaterial) {
  meadowTransmissionNode = null;
  meadowPowerNode = null;
  meadowSheenNode = null;
  /** V03 response gain; null keeps the original graph. */
  meadowTransmissionGainNode = null;

  setupLightingModel(builder) {
    const model = super.setupLightingModel(builder);
    if (!model || !this.meadowTransmissionNode) return model;
    const direct = model.direct;
    const { meadowTransmissionNode, meadowPowerNode, meadowSheenNode, meadowTransmissionGainNode: gain } = this;
    // V03: the gained lobe, with the increment over the original taken from direct diffuse.
    const transmission = gain ? meadowTransmissionNode.mul(gain).clamp(0, 1) : meadowTransmissionNode;
    const reserve = gain ? float(1).sub(transmission.sub(meadowTransmissionNode).max(0)).clamp(0, 1) : null;
    model.direct = function (data, nodeBuilder) {
      const directional = data.lightNode.light?.isDirectionalLight;
      direct.call(this, reserve && directional ? { ...data, lightColor: data.lightColor.mul(reserve) } : data, nodeBuilder);
      if (!directional) return;
      const facing = positionViewDirection.negate().dot(data.lightDirection);
      data.reflectedLight.directDiffuse.addAssign(meadowSunLight(
        data.lightColor, facing, diffuseColor.rgb, transmission, meadowPowerNode, meadowSheenNode,
      ));
    };
    return model;
  }
}

/** Blades and billboard clumps share the same sun response and ambient gust sheen. */
export function applyMeadowSun(material, { uniforms, tuning, pigment, height, gust, exposure, dryness = null, family = 'meadow' }) {
  const tipWeight = height.mul(height);
  const sheen = mix(pigment, vec3(1, 1, 0.86), 0.55)
    .mul(gust).mul(tipWeight).mul(grassGustSheenUniforms.weight);
  material.meadowTransmissionNode = exposure.mul(uniforms.appearance.backlight)
    .mul(tuning.translucencyStrength).mul(leafTransmissionShare);
  material.meadowPowerNode = tuning.translucencyPower;
  material.meadowSheenNode = finish.blades && family === 'meadowBlade'
    ? sheen.mul(mix(vec3(1), vec3(...grass.tint), tipWeight)) : sheen;
  // V03: grass is mature broadleaf with the meadow's own dryness (off: no gain node).
  material.meadowTransmissionGainNode = leafTransmissionGainNode('broadleaf', { dryness, family });
  return material.meadowSheenNode.mul(uniforms.skyColor).mul(0.5);
}

export function createMeadowFoliageMaterial(parameters) {
  const material = new MeadowMaterial(parameters);
  // Keep the shared foliage wrap, with the meadow's own adjustable transmission lobe.
  material.foliageTransmissionNode = float(0);
  const night = smoothstep(0.85, 1, settlementDusk);
  material.foliageWrapDiffuseNode = float(GRASS_WRAP).mul(foliageVisualUniforms.surfaceWrap).mul(mix(1, 0.25, night));
  return material;
}
