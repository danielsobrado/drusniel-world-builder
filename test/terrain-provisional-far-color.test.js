import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  attachTerrainMaterialBakeGpuState,
  createTerrainMaterialBakeGpuState,
  uploadTerrainMaterialBakeGpu,
  uploadTerrainMaterialProvisionalFarColor,
} from '../src/editor/materials/TerrainMaterialBakeGpu.js';
import {
  createTerrainMaterialFarStyle,
  encodeTerrainMaterialFarColor,
} from '../src/editor/materials/TerrainMaterialBakeFarColor.js';
import { encodeProvisionalFarColor } from '../src/editor/materials/TerrainProvisionalFarColor.js';
import { resolveTerrainSubstrates } from '../src/editor/materials/TerrainSubstrateConfig.js';

const CHUNK = 4;
const RENDER = {
  rockColor: '#5f6975', snowColor: '#e8eef2', shorelineColor: '#59604f',
  grassTintStrength: 0.36, wetDarkening: 0.16, shorelineStrength: 0.12, canopyStrength: 0.3,
};
const SUBSTRATES = resolveTerrainSubstrates({ mineral: { color: '#7e8585', tintMix: 0.34 } });
const style = createTerrainMaterialFarStyle({
  grassBottomColor: '#5a7a3a', grassBrightness: 1, dirtColor: '#7a6650', forestColor: '#3b5233',
}, RENDER, SUBSTRATES);

// Red-brown map colour, half grass cover: the unbaked chunk of the left/right tone seam.
function page() {
  const tilePixels = new Uint8Array(CHUNK * CHUNK * 4);
  const surfaceMaskPixels = new Uint8Array(CHUNK * CHUNK * 4);
  for (let i = 0; i < CHUNK * CHUNK; i += 1) {
    tilePixels.set([101, 76, 48, 3], i * 4);
    surfaceMaskPixels.set([0, 128, 0, 255], i * 4);
  }
  return { tilePixels, surfaceMaskPixels, heights: new Float32Array((CHUNK + 1) ** 2) };
}

test('an unbaked chunk takes the bake palette, not the raw map colour', () => {
  const pixels = encodeProvisionalFarColor({ page: page(), chunkSize: CHUNK, resolution: CHUNK, style });
  const expected = new Uint8Array(4);
  const coverage = 128 / 255;
  const grass = coverage;
  const dirt = 1 - coverage;
  encodeTerrainMaterialFarColor(expected, 0, page().tilePixels, 0, style,
    grass / (grass + dirt), dirt / (grass + dirt), 0, 0, 1, 1, 1, 0, 0, 0, 1, 0);
  assert.deepEqual(Array.from(pixels.subarray(0, 4)), Array.from(expected));
  assert.notDeepEqual(Array.from(pixels.subarray(0, 3)), [101, 76, 48]);
});

test('an unbaked chunk of a snow biome is white where the bake will lay snow, and bare on steep rock', () => {
  const snow = { macroSeed: 7, tileSize: 2, classification: { snowLine: 1e4, snowFade: 100, snowConcavity: 1,
    snowWindShift: 0.1, snowPatchScale: 60, snowPatchStrength: 0.2, snowSlopeMax: 1 } };
  const red = (rise) => encodeProvisionalFarColor({ chunkSize: CHUNK, resolution: CHUNK, style, snow, page: { ...page(),
    originX: 0, originZ: 0, snowBiomeCover: new Uint8Array(CHUNK * CHUNK).fill(255),
    heights: Float32Array.from({ length: (CHUNK + 1) ** 2 }, (_, i) => i % (CHUNK + 1) * rise) } })[0];
  assert.ok(red(0) > 200, `flat ${red(0)}`);
  assert.ok(red(6) < 150, `steep ${red(6)}`);
});

test('the provisional colour never replaces a published bake, and a bake replaces it', () => {
  const material = new THREE.MeshBasicMaterial();
  const state = createTerrainMaterialBakeGpuState({
    enabled: true, quality: 'balanced', qualityTiers: { balanced: { resolution: CHUNK } },
  });
  attachTerrainMaterialBakeGpuState(material, state);
  const provisional = new Uint8Array(CHUNK * CHUNK * 4).fill(200);
  assert.ok(uploadTerrainMaterialProvisionalFarColor(material, provisional) > 0);
  assert.equal(state.provisional.value, 1);
  assert.equal(state.textures.farColor.image.data[0], 200);

  const texels = CHUNK * CHUNK;
  uploadTerrainMaterialBakeGpu(material, {
    descriptor: { key: 'baked' },
    resolution: CHUNK,
    channels: {
      macroTint: new Uint8Array(texels * 4), terrainShape: new Uint16Array(texels * 2),
      materialWeights: new Uint8Array(texels * 4), wetnessShoreline: new Uint8Array(texels * 2),
      farColor: new Uint8Array(texels * 4).fill(90), farNormal: new Int8Array(texels * 2),
      canopyWater: new Uint8Array(texels * 2),
    },
  });
  assert.equal(state.provisional.value, 0);
  assert.equal(uploadTerrainMaterialProvisionalFarColor(material, provisional), 0);
  assert.equal(state.textures.farColor.image.data[0], 90);
});

test('the bake runtime lays one provisional colour per unbaked page and leaves published slots alone', async () => {
  const { TerrainMaterialBakeRuntime } = await import('../src/editor/materials/TerrainMaterialBakeRuntime.js');
  const mesh = new THREE.Mesh();
  const gpu = createTerrainMaterialBakeGpuState({
    enabled: true, quality: 'balanced', qualityTiers: { balanced: { resolution: CHUNK } },
  });
  attachTerrainMaterialBakeGpuState(mesh, gpu);
  const slot = {
    slotIndex: 0,
    descriptor: { key: '0:0', chunkX: 0, chunkZ: 0 },
    page: { ...page(), originX: 0, originZ: 0 },
    pageRevision: 1,
    mesh,
    forestFloorKey: null,
    forestFloorPixels: new Uint8Array(16),
    forestFloorSize: 2,
  };
  const runtime = new TerrainMaterialBakeRuntime({
    terrainView: {
      slots: [slot], chunkSize: CHUNK, surfaceMaskChunkRadius: 0, focusChunk: { chunkX: 0, chunkZ: 0 },
      worldStore: { tileSize: 2 }, stylizedConfig: { dirt: { color: '#7a6650' } },
    },
    revisionTracker: {
      materialClock: 0,
      materialRevisionsFor: () => ({ world: 0, tile: 0, height: 0, water: 0, canopy: 0 }),
      touchMaterialField() {},
    },
    config: {
      enabled: true, quality: 'balanced', qualityTiers: { balanced: { resolution: CHUNK } },
      build: { rowsPerYield: 2, maxConcurrent: 0, retryDelayMs: 10 },
      classification: {}, macro: {}, render: RENDER, families: { substrates: SUBSTRATES },
      cache: { maxEntries: 8, maxBytes: 4096, staleWhileRevalidate: true },
      fallback: { allowStale: true, allowProcedural: true },
    },
    onError: (error) => { throw error; },
  });
  const data = gpu.textures.farColor.image.data;
  runtime.update();
  assert.equal(gpu.provisional.value, 1);
  assert.notDeepEqual(Array.from(data.subarray(0, 3)), [101, 76, 48]);
  data.fill(7);
  runtime.update();
  assert.equal(data[0], 7, 'an unchanged page is not re-encoded');

  slot.pageRevision = 2;
  runtime.update();
  assert.notEqual(data[0], 7, 'an edited page is re-encoded');

  gpu.ready.value = 1;
  slot.pageRevision = 3;
  data.fill(9);
  runtime.update();
  assert.equal(data[0], 9, 'a published bake is never overwritten');
  runtime.dispose();
});
