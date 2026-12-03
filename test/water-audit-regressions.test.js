import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { StylizedWaterSlot } from '../src/editor/stylized/StylizedWaterSlot.js';
import { WaterObstacleUpdates } from '../src/editor/stylized/WaterObstacleUpdates.js';
import { UnderwaterCausticsPostProcess } from '../src/editor/water/UnderwaterCausticsPostProcess.js';
import { readFileSync } from 'node:fs';

test('StylizedWaterSlot.dispose cancels pending drawPreparation registration before removing mesh', () => {
  const events = [];
  const mesh = { name: 'water-slot' };
  const slot = Object.create(StylizedWaterSlot.prototype);
  slot.mesh = mesh;
  slot.sharedMaterials = true;
  slot.terrainSlot = { mesh: { userData: {} } };
  slot.terrainView = {
    drawPreparation: { cancel: (target) => events.push(['cancel', target]) },
    scene: { remove: (target) => events.push(['remove', target]) },
  };
  slot.waterFieldTexture = { dispose: () => events.push(['dispose-field']) };
  slot.waterFlowTexture = { dispose: () => events.push(['dispose-flow']) };
  slot.waterAppearanceTexture = { dispose: () => events.push(['dispose-appearance']) };
  slot.waterObstacleTexture = { dispose: () => events.push(['dispose-obstacle']) };

  slot.dispose();
  assert.deepEqual(events[0], ['cancel', mesh]);
  assert.deepEqual(events[1], ['remove', mesh]);
});

test('WaterObstacleUpdates re-schedules a slot whose queued job was dropped while out of refraction range', () => {
  let inRange = true;
  const descriptor = { chunkX: 0, chunkZ: 0, centerWorldX: 0, centerWorldZ: 0 };
  const slot = {
    mesh: { visible: true },
    hasWaterCoverage: true,
    hasRiverWater: true,
    isWithinRefractionRange: () => inRange,
    terrainSlot: { descriptor },
    fieldSize: 4,
    waterObstaclePixels: new Uint8Array(4 * 4 * 4),
    waterObstacleTexture: { needsUpdate: false },
    obstacleDescriptor: null,
    obstacleVersion: -1,
    obstacleEntries: null,
  };
  const surface = {
    config: { water: { qualityTier: 'high', riverSurface: { obstacles: true } } },
    terrainView: { worldStore: { generator: {} }, chunkWorldSize: 32 },
    rockView: {
      manifestStore: { version: 1 },
      placementsByChunk: new Map(),
      prototypeHeights: [1],
    },
    waterSlots: [slot],
  };

  const updates = new WaterObstacleUpdates(surface);
  // Frame 1: slot is in range -> job is queued, but obstacleDescriptor is NOT committed yet.
  updates.schedule();
  assert.equal(updates.pending, 1);
  assert.equal(slot.obstacleDescriptor, null);

  // Frame 2: slot leaves refraction range before flush -> job is dropped.
  inRange = false;
  updates.schedule();
  assert.equal(updates.pending, 0);

  // Frame 3: slot re-enters refraction range at the same store.version -> must re-queue!
  inRange = true;
  updates.schedule();
  assert.equal(updates.pending, 1);
});

test('FrozenWaterNodes does not invoke fwidth() inside non-uniform If() blocks', () => {
  const source = readFileSync(new URL('../src/editor/stylized/FrozenWaterNodes.js', import.meta.url), 'utf8');
  assert.equal(source.includes('fwidth('), false);
});

test('UnderwaterCausticsPostProcess wraps causticOriginOffset by exact multi-wave common period', () => {
  const scale = 0.25;
  const period = (100 * Math.PI * 2) / scale;
  let origin = { x: 0, z: 0 };
  const post = new UnderwaterCausticsPostProcess({
    renderer: { samples: 1 },
    scene: new THREE.Scene(),
    config: {
      enabled: true,
      scale,
      speed: 1,
      contrast: 2,
      intensity: 0.5,
      depthFadeStart: 1,
      depthFadeEnd: 10,
      maxDistance: 60,
      color: '#a8f0ff',
    },
    floatingOrigin: { getState: () => origin },
  });
  const camera = new THREE.PerspectiveCamera();

  post.updateCamera(camera);
  assert.deepEqual(post.causticOriginOffset.value.toArray(), [0, 0]);

  origin = { x: period + 12.5, z: -period * 2 + 7.25 };
  post.updateCamera(camera);
  assert.ok(Math.abs(post.causticOriginOffset.value.x - 12.5) < 1e-3);
  assert.ok(Math.abs(post.causticOriginOffset.value.y - 7.25) < 1e-3);
});
