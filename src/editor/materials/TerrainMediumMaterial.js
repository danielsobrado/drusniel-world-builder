import * as THREE from 'three/webgpu';
import {
  faceDirection,
  float,
  mix,
  mx_noise_float,
  normalViewGeometry,
  oneMinus,
  positionLocal,
  positionWorld,
  select,
  smoothstep,
  uv,
  vec3,
} from 'three/tsl';

import { slotTexture } from './TerrainSlotBindings.js';
import { decodeFarNormal } from './TerrainMaterialBakeGpu.js';
import { createTerrainMacroNormal } from './TerrainMaterialSurfaceGradientNodes.js';
import { forestFloorUv } from '../stylized/forestFloorTexture.js';
import { groundAirEmission, forestSkyFill } from '../stylized/forest/foliageLight.js';
import { withRingStormSnow } from './TerrainRingStormSnow.js';
import { environmentSurface } from '../environment/EnvironmentLookNodes.js';
import { snowLightUniforms } from '../stylized/sky/skyLight.js';
import { applyCloudShadow } from '../stylized/CloudShadow.js';
import { applyJungleMist } from '../stylized/ambient/jungleMistOutput.js';
import { createValleyFogNodes } from '../stylized/mist/ValleyFogShading.js';
import { applyValleyFogOutput } from '../stylized/mist/ValleyFogOutput.js';
import { markOpaqueShadowColor } from '../../render/shadows/OpaqueShadowColor.js';

/**
 * Medium-distance terrain material (Chebyshev chunk distance === 2).
 * Uses baked macro color, decoded macro normals, baked snow/wetness grading,
 * forest floor fill, valley fog, cloud shadows, and jungle mist — omitting
 * near-only graphs (footprints, puddles, snow deformation/sparkle, micro-grain,
 * coast swash, glacier ice, and 3D procedural detail).
 */
export function createTerrainMediumMaterial({
  tileTexture,
  heightTexture,
  forestFloorTexture,
  bakeGpuState = null,
  stylizedConfig = null,
  surfaceEffects = null,
}) {
  const material = new THREE.MeshStandardNodeMaterial({
    name: 'terrain-medium',
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  markOpaqueShadowColor(material, 'terrain');

  const terrainUv = uv();
  const tileSample = slotTexture('tileTexture', tileTexture, terrainUv);
  const tileColor = tileSample.rgb;
  let baseColor = tileColor;
  let snowCover = float(0);
  let wetness = float(0);
  let baseRoughness = float(0.86);

  if (bakeGpuState?.sampleTexture) {
    const resolution = bakeGpuState.resolution ?? 1;
    const bakeUv = resolution > 1
      ? terrainUv.mul((resolution - 1) / resolution).add(0.5 / resolution)
      : terrainUv;
    const farColor = bakeGpuState.sampleTexture('farColor', bakeUv).rgb;
    const blend = bakeGpuState.blend ?? float(0);
    const ready = (bakeGpuState.ready ?? float(0)).greaterThan(0.5);
    // Unbaked: the provisional far colour (TerrainProvisionalFarColor), not the raw map colour.
    const fallback = select((bakeGpuState.provisional ?? float(0)).greaterThan(0.5), farColor, tileColor);
    baseColor = select(ready, mix(fallback, farColor, blend), fallback);

    const farNormalSample = decodeFarNormal(bakeGpuState.sampleTexture('farNormal', bakeUv));
    const macroNormal = createTerrainMacroNormal(farNormalSample);
    material.normalNode = select(ready, macroNormal, normalViewGeometry.mul(faceDirection));

    const materialWeights = bakeGpuState.sampleTexture('materialWeights', bakeUv);
    const wetnessShoreline = bakeGpuState.sampleTexture('wetnessShoreline', bakeUv);
    snowCover = select(ready, materialWeights.a, float(0));
    const storm = withRingStormSnow(baseColor, snowCover);
    baseColor = storm.color;
    snowCover = storm.snow;
    wetness = select(ready, wetnessShoreline.r, float(0));
    baseRoughness = mix(float(0.88), float(0.58), wetness.mul(0.7));

    // Zero-sampler world-space micro-breakup on bare mid-ground slopes so hills
    // don't drop off into smooth clay, plus cool snow lighting to match near chunks.
    const breakup = mx_noise_float(positionWorld.xz.mul(0.085))
      .add(mx_noise_float(positionWorld.xz.mul(0.31)).mul(0.45));
    const bareSlope = oneMinus(snowCover);
    baseColor = baseColor.mul(float(1).add(breakup.mul(0.11).mul(bareSlope)));
    const snowTone = snowLightUniforms.brightness.mul(
      mix(vec3(1), snowLightUniforms.shadeTint, snowLightUniforms.shade.mul(0.55)),
    );
    baseColor = mix(baseColor, baseColor.mul(snowTone), smoothstep(0.15, 0.85, snowCover));
  }

  const authored = environmentSurface('soil', baseColor, baseRoughness, {
    target: 'terrain',
    tile: tileSample.a.mul(255).round(),
    snow: snowCover,
    wetness,
  });
  const finalColor = authored.color.toVar();
  material.colorNode = finalColor;
  material.roughnessNode = authored.roughness;

  if (forestFloorTexture) {
    const forestFloor = slotTexture('forestFloorTexture', forestFloorTexture, forestFloorUv(terrainUv));
    material.emissiveNode = forestSkyFill(material, finalColor, forestFloor, 'terrainMedium', stylizedConfig?.trees?.forestFloor?.living);
  }
  // The near terrain's and the macro backdrop's air in-scatter, so the ring between them does not step.
  const air = groundAirEmission(stylizedConfig?.sky?.groundAir ?? 1);
  material.emissiveNode = material.emissiveNode ? material.emissiveNode.add(air) : air;

  const fog = surfaceEffects?.valleyFog
    ? createValleyFogNodes({
      heightSampler: surfaceEffects.valleyFog.patch,
      config: surfaceEffects.valleyFog.settings,
      time: surfaceEffects.valleyFog.uniforms.time,
      weight: surfaceEffects.valleyFog.uniforms.weight,
      quality: surfaceEffects.valleyFog.quality,
      activeSteps: surfaceEffects.valleyFog.uniforms.activeSteps ?? null,
      protectedDistance: surfaceEffects.valleyFog.fragmentBudget?.fogProtectedDistanceMeters ?? 0,
      sunDirection: surfaceEffects.valleyFog.uniforms.sunDirection,
      sunColor: surfaceEffects.valleyFog.uniforms.sunColor,
      fogColor: surfaceEffects.valleyFog.uniforms.fogColor,
    })
    : null;
  applyValleyFogOutput(material, fog);
  applyJungleMist(material, surfaceEffects?.ambientEffects);

  const terrainHeight = slotTexture('heightTexture', heightTexture, terrainUv).r;
  material.positionNode = positionLocal.add(vec3(0, 0, terrainHeight));
  applyCloudShadow(material, stylizedConfig?.sky);
  return material;
}
