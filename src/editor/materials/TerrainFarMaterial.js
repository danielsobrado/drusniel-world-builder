import * as THREE from 'three/webgpu';
import { float, mix, positionLocal, uv, vec3 } from 'three/tsl';

import { slotTexture } from './TerrainSlotBindings.js';
import { forestFloorUv } from '../stylized/forestFloorTexture.js';
import { groundFillLight } from '../stylized/forest/foliageLight.js';
import { environmentSurface } from '../environment/EnvironmentLookNodes.js';
import { applyCloudShadow } from '../stylized/CloudShadow.js';
import { applyJungleMist } from '../stylized/ambient/jungleMistOutput.js';
import { markOpaqueShadowColor } from '../../render/shadows/OpaqueShadowColor.js';

/**
 * Lightweight far-distance terrain material (Chebyshev chunk distance >= 2).
 * Preserves exact heightfield geometry, baked macro color, forest canopy fill,
 * environment grading, cloud shadows, and jungle mist without compiling near-only
 * detail graphs (footprints, snow relief/deformation, puddles, micro-grain).
 */
export function createTerrainFarMaterial({
  tileTexture,
  heightTexture,
  forestFloorTexture,
  bakeGpuState = null,
  stylizedConfig = null,
  surfaceEffects = null,
}) {
  const material = new THREE.MeshStandardNodeMaterial({
    name: 'terrain-far',
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  markOpaqueShadowColor(material, 'terrain');
  const terrainUv = uv();
  const tileSample = slotTexture('tileTexture', tileTexture, terrainUv);
  const tileColor = tileSample.rgb;
  let baseColor = tileColor;
  if (bakeGpuState?.sampleTexture) {
    const resolution = bakeGpuState.resolution ?? 1;
    const bakeUv = resolution > 1
      ? terrainUv.mul((resolution - 1) / resolution).add(0.5 / resolution)
      : terrainUv;
    const farColor = bakeGpuState.sampleTexture('farColor', bakeUv).rgb;
    baseColor = mix(tileColor, farColor, bakeGpuState.blend ?? float(0));
  }
  const authored = environmentSurface('soil', baseColor, float(0.88), {
    target: 'terrain',
    tile: tileSample.a.mul(255).round(),
    snow: float(0),
    wetness: float(0),
  });
  const finalColor = authored.color.toVar();
  material.colorNode = finalColor;
  material.roughnessNode = authored.roughness;
  if (forestFloorTexture) {
    const forestFloor = slotTexture('forestFloorTexture', forestFloorTexture, forestFloorUv(terrainUv)).r;
    material.emissiveNode = groundFillLight(finalColor, forestFloor);
  }
  applyJungleMist(material, surfaceEffects?.ambientEffects);
  const terrainHeight = slotTexture('heightTexture', heightTexture, terrainUv).r;
  material.positionNode = positionLocal.add(vec3(0, 0, terrainHeight));
  applyCloudShadow(material, stylizedConfig?.sky);
  return material;
}
