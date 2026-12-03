import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  bakeTerrainMaterialPage,
  captureTerrainMaterialBakeSource,
} from '../src/editor/materials/TerrainMaterialBakeCpu.js';
import { createTerrainMaterialBakeDescriptor } from '../src/editor/materials/TerrainMaterialBakeDescriptor.js';
import {
  attachTerrainMaterialBakeGpuState,
  createTerrainMaterialBakeGpuState,
} from '../src/editor/materials/TerrainMaterialBakeGpu.js';
import { TerrainMaterialBakeGpuBridge } from '../src/editor/materials/TerrainMaterialBakeGpuBridge.js';
import { TerrainMaterialBakeRuntime } from '../src/editor/materials/TerrainMaterialBakeRuntime.js';
import { createTerrainMaterialFamilyMultiplier } from '../src/editor/materials/TerrainMaterialStochasticNodes.js';
import { createTerrainSurfaceNormal } from '../src/editor/materials/TerrainMaterialSurfaceGradientNodes.js';
import { createSandOpticalResponse } from '../src/editor/materials/SandSurfaceShading.js';
import { createTerrainOccluderGeometry } from '../src/editor/world/terrainOccluderProxy.js';
import { createSlotGeometry, fitSlotBoundsToRange } from '../src/editor/world/TerrainSlotBounds.js';
import { MacroFarTerrainView } from '../src/editor/world/MacroFarTerrainView.js';
import { InfiniteTerrainView } from '../src/editor/InfiniteTerrainView.js';
import { float, vec2, vec3, vec4 } from 'three/tsl';

function makeBakeConfig(resolution = 4) {
  return {
    enabled: true,
    quality: 'balanced',
    qualityTiers: { balanced: { resolution } },
    build: { rowsPerYield: 4, retryDelayMs: 50 },
    render: { publishFadeMs: 100 },
    classification: {
      rockSlopeStart: 0.18,
      rockSlopeFull: 0.62,
      snowLine: 26,
      snowFade: 8,
      snowSlopeMax: 0.55,
      shorelineRadiusCells: 4,
      wetnessRadiusCells: 2,
    },
    macro: {
      scaleMeters: 120,
      strength: 0.14,
      seedOffset: 2401,
      heightShadeScale: 0.018,
      minHeightShade: 0.72,
      maxHeightShade: 1.22,
      wetDarkening: 0.18,
    },
  };
}

test('CPU bake encodes neutral aridEcotone (128) when absent and applies talus only in concave hollows', async () => {
  const chunkSize = 4;
  const tilePixels = new Uint8Array(chunkSize * chunkSize * 4);
  const surfaceMaskPixels = new Uint8Array(chunkSize * chunkSize * 4);
  const envField = new Uint8Array(chunkSize * chunkSize * 5);
  for (let i = 0; i < chunkSize * chunkSize; i += 1) {
    tilePixels.set([90, 140, 70, 4], i * 4);
    surfaceMaskPixels.set([0, 255, 0, 255], i * 4);
    envField.set([128, 128, 128, 128, 128], i * 5);
  }
  // Gentle uniform slope below rockSlopeStart (0.18), zero curvature -> should produce zero talus rock.
  const flatHeights = new Float32Array((chunkSize + 1) ** 2);
  for (let z = 0; z <= chunkSize; z += 1) {
    for (let x = 0; x <= chunkSize; x += 1) {
      flatHeights[z * (chunkSize + 1) + x] = x * 0.12;
    }
  }
  const desc = createTerrainMaterialBakeDescriptor({
    chunkX: 0,
    chunkZ: 0,
    quality: 'balanced',
    revisions: { world: 0, tile: 0, height: 0, water: 0, canopy: 0 },
  });
  const flatSource = captureTerrainMaterialBakeSource({
    page: { originX: 0, originZ: 0, tilePixels, surfaceMaskPixels, heights: flatHeights, envField },
  });
  const flatResult = await bakeTerrainMaterialPage({
    source: flatSource,
    descriptor: desc,
    config: makeBakeConfig(4),
    chunkSize,
    tileSize: 1,
    worldSeed: 1,
    yieldControl: async () => {},
  });

  // Neutral aridEcotone fallback must be 128 (not 255 = full desert sand).
  for (let i = 0; i < 16; i += 1) {
    assert.equal(flatResult.value.channels.macroTint[i * 4 + 3], 128);
  }
  // Flat slope (slope = 0.12 < rockSlopeStart 0.18, curvature = 0) must not get talus rock.
  assert.equal(flatResult.value.channels.materialWeights[(1 * 4 + 1) * 4 + 2], 0);

  // Concave hollow (neighbors higher than center, curvature > 0) with moderate slope should get talus rock.
  const hollowHeights = new Float32Array((chunkSize + 1) ** 2);
  for (let z = 0; z <= chunkSize; z += 1) {
    for (let x = 0; x <= chunkSize; x += 1) {
      const dx = x - 2;
      const dz = z - 2;
      hollowHeights[z * (chunkSize + 1) + x] = 0.08 * (dx * dx + dz * dz) + x * 0.12;
    }
  }
  const hollowSource = captureTerrainMaterialBakeSource({
    page: { originX: 0, originZ: 0, tilePixels, surfaceMaskPixels, heights: hollowHeights, envField },
  });
  const hollowResult = await bakeTerrainMaterialPage({
    source: hollowSource,
    descriptor: desc,
    config: makeBakeConfig(4),
    chunkSize,
    tileSize: 1,
    worldSeed: 1,
    yieldControl: async () => {},
  });
  assert.ok(hollowResult.value.channels.materialWeights[(2 * 4 + 2) * 4 + 2] > 0);
});

test('TerrainMaterialBakeGpuBridge failed slot does not starve subsequent slots when maxUploads = 1', () => {
  const cfg = makeBakeConfig(4);
  const makeSlot = (slotIndex, key, broken = false) => {
    const mesh = new THREE.Mesh();
    const gpuState = createTerrainMaterialBakeGpuState(cfg);
    attachTerrainMaterialBakeGpuState(mesh, gpuState);
    const texels = 16;
    return {
      slotIndex,
      descriptor: { key: `${slotIndex}:0` },
      mesh,
      materialBake: {
        descriptor: { key },
        resolution: broken ? 999 : 4,
        channels: {
          macroTint: new Uint8Array(texels * 4),
          terrainShape: new Uint16Array(texels * 2),
          materialWeights: new Uint8Array(texels * 4),
          wetnessShoreline: new Uint8Array(texels * 2),
          farColor: new Uint8Array(texels * 4),
          farNormal: new Int8Array(texels * 2),
          canopyWater: new Uint8Array(texels * 2),
        },
      },
    };
  };

  const brokenSlot = makeSlot(0, 'page-broken', true);
  const healthySlot = makeSlot(1, 'page-healthy', false);
  const bridge = new TerrainMaterialBakeGpuBridge({
    terrainView: { slots: [brokenSlot, healthySlot] },
    config: cfg,
    reportError: () => {},
  });

  // Frame 1: brokenSlot attempts upload and fails (sets failedKey).
  bridge.update({ maxUploads: 1 });
  assert.equal(bridge.stateFor(brokenSlot).failedKey, 'page-broken');
  assert.equal(bridge.stateFor(healthySlot).key, null);

  // Frame 2: brokenSlot is skipped without consuming the upload budget, so healthySlot uploads!
  bridge.update({ maxUploads: 1 });
  assert.equal(bridge.stateFor(healthySlot).key, 'page-healthy');
});

test('TerrainMaterialBakeRuntime waitForFresh clears pendingKey when whenResident resolves false', async () => {
  const cfg = makeBakeConfig(4);
  const runtime = Object.create(TerrainMaterialBakeRuntime.prototype);
  runtime.disposed = false;
  runtime.config = cfg;
  runtime.cache = {
    whenResident: async () => false,
  };
  const slot = { descriptor: { key: '0:0' } };
  const state = { generation: 1, chunkKey: '0:0', pendingKey: 'k1', retryAt: 0 };

  runtime.waitForFresh(slot, state, { key: 'k1' }, 1);
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(state.pendingKey, null);
  assert.ok(state.retryAt > 0);
});

test('TerrainMaterialStochasticNodes regionalBranches compiles with explicit gradients and uniform micro detail', () => {
  const atlas = new THREE.DataArrayTexture(new Uint8Array(4 * 4 * 4 * 4), 4, 4, 4);
  const node = createTerrainMaterialFamilyMultiplier({
    atlas,
    worldXZ: vec2(10, 20),
    terrainHeight: float(5),
    cameraDistance: float(15),
    materialWeights: vec4(0.6, 0.3, 0.1, 0),
    terrainShape: vec2(0.5, 0.1),
    farNormal: vec2(0.1, 0.2),
    wetness: float(0.2),
    canopy: float(0.1),
    regionalBranches: true,
    families: {
      enabled: true,
      strength: 0.7,
      mesoScaleMeters: 16,
      mesoStrength: 0.3,
      microScaleMeters: 2,
      microStrength: 0.1,
      microFadeStartDistance: 20,
      microFadeEndDistance: 80,
      variantCellMeters: 12,
      variantsPerFamily: 1,
      scaleJitter: 0.1,
      contrastPreservation: 0.5,
      secondaryMinWeight: 0.1,
      secondaryBlendStrength: 0.5,
      dominantFadePower: 1,
      projection: { slopeStart: 0.2, slopeFull: 0.6, verticalScale: 1 },
      environment: { wetDetailScale: 0.8, canopyDetailScale: 0.9 },
    },
  });
  assert.ok(node);
  assert.ok(createTerrainSurfaceNormal({
    encodedNormal: vec2(0, 0),
    detailHeight: float(0),
    detailStrength: float(1),
  }));
  assert.ok(createSandOpticalResponse({
    localMeters: vec2(1, 2),
    originMeters: vec2(0, 0),
    worldNormal: vec3(0, 1, 0),
    sun: vec3(0, 1, 0),
    sandWeight: float(1),
  }));
});

test('MacroFarTerrainView shifts mesh position immediately on floating-origin snap while rebuilding', () => {
  let origin = { x: 0, z: 0 };
  const listeners = new Set();
  const floatingOrigin = {
    getState: () => origin,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const view = Object.create(MacroFarTerrainView.prototype);
  view.floatingOrigin = floatingOrigin;
  view.builtOriginX = 100;
  view.builtOriginZ = -200;
  view.mesh = { position: new THREE.Vector3(), visible: true };
  let alpineOrigin = null;
  view.alpine = { setOrigin: (o) => { alpineOrigin = o; } };
  view.unsubscribeOrigin = floatingOrigin.subscribe(() => view.syncOrigin());

  origin = { x: 256, z: -64 };
  for (const fn of listeners) fn();

  assert.equal(view.mesh.position.x, 100 - 256);
  assert.equal(view.mesh.position.z, -200 - (-64));
  assert.deepEqual(alpineOrigin, origin);
  view.unsubscribeOrigin();
});

test('InfiniteTerrainView assignSlot cancels drawPreparation and uploadPage bumps slot.token', () => {
  const canceled = [];
  const view = Object.create(InfiniteTerrainView.prototype);
  view.disposed = false;
  view.clock = 1;
  view.focusChunk = null;
  view.drawPreparation = { cancel: (mesh) => canceled.push(mesh) };
  view.positionSlot = () => {};
  view.worldStore = { requestChunk: () => new Promise(() => {}) };
  view.pendingFetches = new Set();
  view.commitPage = () => {};

  const slot = {
    token: 3,
    key: '0:0',
    descriptor: { key: '0:0', chunkX: 0, chunkZ: 0 },
    lastUsed: 0,
    loading: false,
    retryAt: null,
    desiredMaterial: { id: 'old-mat' },
    mesh: { visible: true },
  };
  view.assignSlot(slot, { key: '1:1', chunkX: 1, chunkZ: 1 });
  assert.deepEqual(canceled, [slot.mesh]);
  assert.equal(slot.desiredMaterial, null);
  assert.equal(slot.mesh.visible, false);

  const tokenBeforeUpload = slot.token;
  view.uploadPage(slot, { renderPixelsDirty: false });
  assert.equal(slot.token, tokenBeforeUpload + 1);
});

test('fitSlotBoundsToRange bumps geometry.userData.boundsVersion', () => {
  const base = new THREE.PlaneGeometry(10, 10, 1, 1);
  const geo = createSlotGeometry(base);
  const v0 = geo.userData.boundsVersion ?? 0;
  fitSlotBoundsToRange(geo, -5, 10, 10, 2);
  const v1 = geo.userData.boundsVersion;
  fitSlotBoundsToRange(geo, -5, 50, 10, 2);
  const v2 = geo.userData.boundsVersion;
  assert.ok(v1 > v0);
  assert.ok(v2 > v1);
  base.dispose();
});

test('createTerrainOccluderGeometry has upward-facing winding and covers full chunk when chunkSize % stride !== 0', () => {
  const chunkSize = 10;
  const tileSize = 2;
  const heights = new Float32Array((chunkSize + 1) ** 2);
  const geo = createTerrainOccluderGeometry({ heights, chunkSize, tileSize, step: 4, sink: 0.5 });

  // 10 / 4 = 2.5 -> Math.ceil(2.5) + 1 = 4 samples per axis, reaching exact far edges (+half, -half).
  const pos = geo.getAttribute('position');
  let maxX = -Infinity;
  let minZ = Infinity;
  for (let i = 0; i < pos.count; i += 1) {
    maxX = Math.max(maxX, pos.getX(i));
    minZ = Math.min(minZ, pos.getZ(i));
  }
  assert.equal(maxX, (chunkSize / 2) * tileSize);
  assert.equal(minZ, -(chunkSize / 2) * tileSize);

  // Check first triangle normal points +Y (upward).
  const idx = geo.getIndex();
  const a = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(0));
  const b = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(1));
  const c = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(2));
  const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  assert.ok(normal.y > 0, `expected upward normal, got y=${normal.y}`);
  geo.dispose();
});
