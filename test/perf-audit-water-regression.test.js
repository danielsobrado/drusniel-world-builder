import test from 'node:test';
import assert from 'node:assert/strict';
import { WaterReflectionController } from '../src/render/reflections/WaterReflectionController.js';
import { WaterObstacleUpdates } from '../src/editor/stylized/WaterObstacleUpdates.js';

test('reflection readiness rejects previous generations and remote probes', () => {
  const controller = Object.assign(Object.create(WaterReflectionController.prototype), {
    view: { floatingOrigin: { getState: () => ({ x: 1000, z: 2000 }) }, chunkWorldSize: 64 },
    config: { reachMeters: 100 },
    residencyReady: true, residency: { hasNearby: () => true },
    canonicalProbe: { x: 1010, z: 2020 }, probeY: 15,
    captureGeneration: 3, publishedGeneration: 3, planarAttemptGeneration: 3,
    valid: { value: 1 }, planarValid: { value: 1 }, planarTarget: {},
    hasCanonicalProbe: true,
  });
  const camera = { position: { x: 10, y: 15, z: 20 } };
  assert.equal(controller.getPreparationStatus(camera, {}).ready, true);
  camera.position.x += 60;
  assert.equal(controller.getPreparationStatus(camera, {}).ready, false);
  camera.position.x -= 60;
  controller.invalidate();
  assert.equal(controller.getPreparationStatus(camera, {}).ready, false);
  controller.valid.value = 1;
  controller.hasCanonicalProbe = true;
  controller.publishedGeneration = controller.captureGeneration;
  assert.equal(controller.getPreparationStatus(camera, {}).ready, false);
  controller.planarAttemptGeneration = controller.captureGeneration;
  assert.equal(controller.getPreparationStatus(camera, {}).ready, true);
  controller.residency.hasNearby = () => false;
  controller.invalidate();
  assert.equal(controller.getPreparationStatus(camera, {}).ready, true);
});

test('water obstacle preparation drops jobs when a slot loses eligibility', () => {
  let inRange = true;
  const slot = { mesh: { visible: true }, hasWaterCoverage: true, hasRiverWater: true,
    terrainSlot: { descriptor: { chunkX: 0, chunkZ: 0 } }, isWithinRefractionRange: () => inRange };
  const generator = {};
  const surface = { config: { water: {} }, terrainView: { worldStore: { generator } },
    rockView: { manifestStore: { version: 1 }, placementsByChunk: new Map() }, waterSlots: [slot] };
  const updates = new WaterObstacleUpdates(surface);
  updates.schedule();
  assert.equal(updates.pending, 1);
  updates.active = updates.jobs.get(slot);
  updates.jobs.delete(slot);
  inRange = false;
  updates.schedule();
  assert.equal(updates.pending, 0);
  inRange = true;
  updates.schedule();
  assert.equal(updates.pending, 1);
  surface.config.water.riverSurface = { obstacles: false };
  updates.schedule();
  assert.equal(updates.pending, 0);
});
