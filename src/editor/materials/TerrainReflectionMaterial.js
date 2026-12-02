import * as THREE from 'three/webgpu';
import { float, mix, positionLocal, uv, vec3 } from 'three/tsl';

import { slotTexture } from './TerrainSlotBindings.js';

/**
 * Lightweight terrain material for auxiliary reflection captures (cubemap & planar).
 * Preserves exact heightfield geometry and baked macro biome color without compiling
 * the full near-detail terrain megashader into single-target reflection pipelines.
 */
export function createTerrainReflectionMaterial({
  tileTexture,
  heightTexture,
  bakeGpuState = null,
}) {
  const material = new THREE.MeshStandardNodeMaterial({
    name: 'terrain-reflection',
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const terrainUv = uv();
  const tileColor = slotTexture('tileTexture', tileTexture, terrainUv).rgb;
  let colorNode = tileColor;
  if (bakeGpuState?.sampleTexture) {
    const resolution = bakeGpuState.resolution ?? 1;
    const bakeUv = resolution > 1
      ? terrainUv.mul((resolution - 1) / resolution).add(0.5 / resolution)
      : terrainUv;
    const farColor = bakeGpuState.sampleTexture('farColor', bakeUv).rgb;
    colorNode = mix(tileColor, farColor, bakeGpuState.blend ?? float(0));
  }
  material.colorNode = colorNode;
  const terrainHeight = slotTexture('heightTexture', heightTexture, terrainUv).r;
  material.positionNode = positionLocal.add(vec3(0, 0, terrainHeight));
  return material;
}
