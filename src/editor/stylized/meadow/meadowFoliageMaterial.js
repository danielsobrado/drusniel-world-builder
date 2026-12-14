import * as THREE from 'three/webgpu';
import { diffuseColor, float, mix, positionViewDirection, smoothstep, vec3 } from 'three/tsl';
import { grassGustSheenUniforms } from '../ambient/GrassGustSheen.js';
import { foliageMaterialClass } from '../forest/FoliageNodeMaterial.js';
import { leafTransmissionShare } from '../forest/foliageLight.js';
import { foliageVisualUniforms } from '../forest/FoliageVisualUniforms.js';
import { settlementDusk } from '../../world/settlements/view/SettlementDusk.js';

export const GRASS_WRAP = 0.54;

/** Directional light already includes cloud and shadow-map attenuation. */
export function meadowSunLight(light, facing, albedo, transmission, power, sheen) {
  const through = facing.max(0).pow(power).mul(transmission);
  return albedo.mul(through).add(sheen).mul(light).mul(1 / Math.PI);
}

class MeadowMaterial extends foliageMaterialClass(THREE.MeshStandardNodeMaterial) {
  meadowTransmissionNode = null;
  meadowPowerNode = null;
  meadowSheenNode = null;

  setupLightingModel(builder) {
    const model = super.setupLightingModel(builder);
    if (!model || !this.meadowTransmissionNode) return model;
    const direct = model.direct;
    const { meadowTransmissionNode, meadowPowerNode, meadowSheenNode } = this;
    model.direct = function (data, nodeBuilder) {
      direct.call(this, data, nodeBuilder);
      if (!data.lightNode.light?.isDirectionalLight) return;
      const facing = positionViewDirection.negate().dot(data.lightDirection);
      data.reflectedLight.directDiffuse.addAssign(meadowSunLight(
        data.lightColor, facing, diffuseColor.rgb, meadowTransmissionNode, meadowPowerNode, meadowSheenNode,
      ));
    };
    return model;
  }
}

/** Blades and billboard clumps share the same sun response and ambient gust sheen. */
export function applyMeadowSun(material, { uniforms, tuning, pigment, height, gust, exposure }) {
  const sheen = mix(pigment, vec3(1, 1, 0.86), 0.55)
    .mul(gust).mul(height.mul(height)).mul(grassGustSheenUniforms.weight);
  material.meadowTransmissionNode = exposure.mul(uniforms.appearance.backlight)
    .mul(tuning.translucencyStrength).mul(leafTransmissionShare);
  material.meadowPowerNode = tuning.translucencyPower;
  material.meadowSheenNode = sheen;
  return sheen.mul(uniforms.skyColor).mul(0.5);
}

export function createMeadowFoliageMaterial(parameters) {
  const material = new MeadowMaterial(parameters);
  // Keep the shared foliage wrap, with the meadow's own adjustable transmission lobe.
  material.foliageTransmissionNode = float(0);
  const night = smoothstep(0.85, 1, settlementDusk);
  material.foliageWrapDiffuseNode = float(GRASS_WRAP).mul(foliageVisualUniforms.surfaceWrap).mul(mix(1, 0.25, night));
  return material;
}
