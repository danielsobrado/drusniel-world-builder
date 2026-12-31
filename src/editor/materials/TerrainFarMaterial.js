import * as THREE from 'three/webgpu';
import { float, mix, positionLocal, select, texture, uniform, uv, vec3 } from 'three/tsl';

import { TERRAIN_SLOT_KEY, slotTexture } from './TerrainSlotBindings.js';
import { forestFloorUv } from '../stylized/forestFloorTexture.js';
import { groundAirEmission, forestSkyFill } from '../stylized/forest/foliageLight.js';
import { withRingStormSnow } from './TerrainRingStormSnow.js';
import { environmentSurface } from '../environment/EnvironmentLookNodes.js';
import { applyCloudShadow } from '../stylized/CloudShadow.js';
import { applyJungleMist } from '../stylized/ambient/jungleMistOutput.js';
import { markOpaqueShadowColor } from '../../render/shadows/OpaqueShadowColor.js';

/**
 * Lightweight far-distance terrain material (Chebyshev chunk distance >= 2).
 * Preserves exact heightfield geometry, baked macro color, forest canopy fill,
 * environment grading, a storm's snow cover, ground air, cloud shadows, and jungle mist without
 * compiling near-only detail graphs (footprints, snow relief/deformation, puddles, micro-grain).
 */
export function createTerrainFarMaterial({
  layers = null,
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
  const layer = layers && uniform(0, 'int').onObjectUpdate(({ object }) =>
    object?.userData?.[TERRAIN_SLOT_KEY]?.slotIndex ?? 0);
  const tileSample = layers ? texture(layers.tiles.texture, terrainUv).depth(layer) : slotTexture('tileTexture', tileTexture, terrainUv);
  const tileColor = tileSample.rgb;
  let baseColor = tileColor;
  if (bakeGpuState?.sampleTexture) {
    const resolution = bakeGpuState.resolution ?? 1;
    const bakeUv = resolution > 1
      ? terrainUv.mul((resolution - 1) / resolution).add(0.5 / resolution)
      : terrainUv;
    const farColor = bakeGpuState.sampleTexture('farColor', bakeUv).rgb;
    // Unbaked: the provisional far colour (TerrainProvisionalFarColor), not the raw map colour.
    const fallback = select((bakeGpuState.provisional ?? float(0)).greaterThan(0.5), farColor, tileColor);
    baseColor = mix(fallback, farColor, bakeGpuState.blend ?? float(0));
  }
  const storm = withRingStormSnow(baseColor);
  const authored = environmentSurface('soil', storm.color, float(0.88), {
    target: 'terrain',
    tile: tileSample.a.mul(255).round(),
    snow: storm.snow,
    wetness: float(0),
  });
  const finalColor = authored.color.toVar();
  material.colorNode = finalColor;
  material.roughnessNode = authored.roughness;
  if (forestFloorTexture) {
    const forestFloor = slotTexture('forestFloorTexture', forestFloorTexture, forestFloorUv(terrainUv));
    material.emissiveNode = forestSkyFill(material, finalColor, forestFloor, 'terrainFar', stylizedConfig?.trees?.forestFloor?.living);
  }
  // The near terrain's and the macro backdrop's air in-scatter, so the ring between them does not step.
  const air = groundAirEmission(stylizedConfig?.sky?.groundAir ?? 1);
  material.emissiveNode = material.emissiveNode ? material.emissiveNode.add(air) : air;
  applyJungleMist(material, surfaceEffects?.ambientEffects);
  const terrainHeight = layers ? texture(layers.heights.texture, terrainUv).depth(layer).r
    : slotTexture('heightTexture', heightTexture, terrainUv).r;
  material.positionNode = positionLocal.add(vec3(0, 0, terrainHeight));
  applyCloudShadow(material, stylizedConfig?.sky);
  return material;
}
