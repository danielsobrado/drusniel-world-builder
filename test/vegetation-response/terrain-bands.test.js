import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { float, positionWorld, uv, vec3, vec4 } from 'three/tsl';
import { createTerrainMaterialBakeConfig } from '../../src/editor/materials/TerrainMaterialBakeConfig.js';
import { createTerrainMaterialBakedSurface } from '../../src/editor/materials/TerrainMaterialBakedNodes.js';
import { createTerrainMaterialBakeGpuState } from '../../src/editor/materials/TerrainMaterialBakeGpu.js';
import { configureVegetationResponse, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { buildShader, shaderTestRenderer } from '../helpers/buildShader.js';

const materialBake = createTerrainMaterialBakeConfig(yaml.load(readFileSync(
  new URL('../../config/terrain-material-bake.yaml', import.meta.url), 'utf8',
)));

test('V05 uses existing textures in the near, mid and provisional/baked far graphs', t => {
  t.after(() => configureVegetationResponse());
  const gpuState = createTerrainMaterialBakeGpuState(materialBake);
  t.after(() => { for (const texture of new Set(Object.values(gpuState.textures))) texture.dispose(); });
  const snow = new Float32Array(256);
  snow[9] = .4;
  for (const forceWebGL of [false, true]) {
    const samplers = [];
    for (const enabled of [false, true]) {
      configureVegetationResponse({ enabled, features: { V05: enabled } });
      const material = new THREE.MeshStandardNodeMaterial();
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
      const surface = createTerrainMaterialBakedSurface({
        stylizedConfig: { materialBake, color: { bottom: '#477233', brightness: 1 }, dirt: { color: '#765432' }, biomeLooks: { snow: { ground: snow } } }, gpuState,
        terrainUv: uv(), tileId: uv().x.mul(255).round(), worldXZ: positionWorld.xz,
        cameraDistance: positionWorld.length(), terrainHeight: positionWorld.y,
        proceduralColor: vec3(.2), tileColor: vec3(.3), heightShade: float(.93), fallbackWeights: vec4(1, 0, 0, 0),
        soil: enabled ? { coverage: uv().y, canopy: uv().x, litter: float(.6), free: float(.8),
          body: vec3(.1, .2, .08), litterColor: vec3(.2, .15, .12) } : null,
      });
      material.colorNode = surface.color;
      const shader = buildShader(mesh, shaderTestRenderer({ forceWebGL }));
      samplers.push(shader.fragmentShader.match(/textureSample\w*\(|\btexture\(/g)?.length ?? 0);
      if (enabled) assert.deepEqual(new Set(vegetationResponseState().consumers.V05), new Set(['terrain', 'terrain-baked', 'terrainFar']));
      mesh.geometry.dispose();
      material.dispose();
    }
    assert.ok(samplers[0] > 0);
    assert.equal(samplers[0], samplers[1]);
  }
});
