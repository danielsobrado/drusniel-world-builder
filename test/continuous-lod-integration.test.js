import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChunkLodPlan } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { ObjectLodController } from '../src/editor/ObjectLodController.js';
import { resolveRenderEnhancements } from '../src/config/RenderEnhancements.js';

// One chunk centred at (32, -32); 14 m objects project ~8729 / distance pixels.
// Ungated: these cases test the fade itself; test/lod-publication-gating.test.js covers 1D.
function planner(continuous, states, anchors = () => ({ x: 32, y: 0, z: -32 })) {
  return (distance, timestamp) => buildChunkLodPlan({
    focus: { chunkX: 0, chunkZ: 0 }, radius: 0, chunkWorldSize: 64,
    floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
    camera: { position: { x: 32, y: 7, z: -32 + distance }, fov: 60, zoom: 1 },
    viewportHeight: 720, objectHeight: 14,
    thresholds: { nearPixels: 150, proxyPixels: 80, impostorPixels: 50, clusterPixels: 0, hysteresisRatio: 0.2 },
    radii: { meshRadius: 9, proxyRadius: 10, impostorRadius: 11, clusterRadius: 12 },
    transitionStates: states, timestamp, transitionMs: 300,
    positionForChunk: anchors, continuous, publicationGated: false,
  });
}

test('continuous chunk plans reverse a fade in place; legacy restarts from the dominant band', () => {
  const continuousStates = new Map();
  const legacyStates = new Map();
  for (const [states, continuous] of [[continuousStates, true], [legacyStates, false]]) {
    const plan = planner(continuous, states);
    plan(20, 0);
    plan(20, 1000);
    plan(90, 1100);
    plan(20, 1190);
  }
  const reversed = continuousStates.get('0:0');
  assert.equal(reversed.from, 'near');
  assert.equal(reversed.target, 'proxy');
  assert.equal(reversed.goal, 'near');
  assert.equal(reversed.desired, 'near');
  assert.ok(Math.abs(reversed.coverage - 0.3) < 1e-9);
  assert.deepEqual(reversed.representations.map(rep => rep.ditherDirection), [-1, 1]);

  const legacy = legacyStates.get('0:0');
  assert.equal(legacy.from, 'near');
  assert.equal(legacy.target, 'near');
  assert.equal(legacy.complete, true, 'legacy snaps to its dominant band');
});

test('continuous chunk plans hold a live fade through a data gap instead of fading from culled', () => {
  const states = new Map();
  let available = true;
  const plan = planner(true, states, () => (available ? { x: 32, y: 0, z: -32 } : null));
  plan(20, 0);
  plan(20, 1000);
  plan(90, 1100);
  plan(90, 1160);
  available = false;
  const gap = plan(90, 1400);
  const held = states.get('0:0');
  assert.equal(held.waitingForData, undefined);
  assert.ok(Math.abs(held.coverage - 0.2) < 1e-9);
  assert.equal(gap.entries[0].ready, false);
  available = true;
  plan(90, 1430);
  assert.ok(Math.abs(states.get('0:0').coverage - 0.3) < 1e-9, 'no fade time spent while held');

  const legacyStates = new Map();
  let legacyAvailable = true;
  const legacy = planner(false, legacyStates, () => (legacyAvailable ? { x: 32, y: 0, z: -32 } : null));
  legacy(20, 0);
  legacy(20, 1000);
  legacy(90, 1100);
  legacyAvailable = false;
  legacy(90, 1160);
  assert.equal(legacyStates.get('0:0').waitingForData, true, 'legacy control keeps the old waiting restart');
});

test('a never-drawn chunk still reports waiting for data with the switch on', () => {
  const states = new Map();
  planner(true, states, () => null)(20, 0);
  assert.equal(states.get('0:0').waitingForData, true);
});

test('continuous chunk plans emit one transition event per intent change, not per evaluation', () => {
  const states = new Map();
  const events = [];
  const build = (distance, timestamp) => buildChunkLodPlan({
    focus: { chunkX: 0, chunkZ: 0 }, radius: 0, chunkWorldSize: 64,
    floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
    camera: { position: { x: 32, y: 7, z: -32 + distance }, fov: 60, zoom: 1 },
    viewportHeight: 720, objectHeight: 14,
    thresholds: { nearPixels: 150, proxyPixels: 80, impostorPixels: 50, clusterPixels: 0, hysteresisRatio: 0.2 },
    radii: { meshRadius: 9, proxyRadius: 10, impostorRadius: 11, clusterRadius: 12 },
    transitionStates: states, timestamp, transitionMs: 300, continuous: true, publicationGated: false,
    onTransition: event => events.push(event),
  });
  build(20, 0);
  build(90, 100);
  build(90, 150);
  build(90, 200);
  build(20, 250);
  build(20, 300);
  assert.deepEqual(events.map(event => [event.from, event.to]), [['near', 'proxy'], ['proxy', 'near']]);
});

function objectPlacement() {
  return { object: { id: 1 }, matrix: { id: 1 }, worldPosition: { x: 0, y: 0, z: -10 }, worldHeight: 2 };
}

test('object LOD with the switch on reverses a fade without restarting it', () => {
  const controller = new ObjectLodController({ nearPixels: 1, coarsePixels: 0.5, transitionMs: 240, continuous: true });
  const placements = [objectPlacement()];
  controller.seed(placements, 'near', 0);
  const camera = { position: { x: 0, y: 0, z: 1590 }, isOrthographicCamera: false, fov: 60, zoom: 1 };
  controller.plan({ placements, camera, viewportHeight: 720, timestamp: 0, force: true });
  assert.equal(controller.states.get(1).target, 'proxy');
  camera.position.z = 0;
  controller.plan({ placements, camera, viewportHeight: 720, timestamp: 120, force: true });
  const state = controller.states.get(1);
  assert.equal(state.continuous, true);
  assert.equal(state.goal, 'near');
  assert.ok(Math.abs(state.coverage - 0.5) < 1e-9);
  assert.equal(controller.transitionIds.has(1), true);
});

test('continuousLodTransitions is a boolean switch with a URL override', () => {
  assert.equal(resolveRenderEnhancements().continuousLodTransitions, false);
  assert.equal(resolveRenderEnhancements({ continuousLodTransitions: true }).continuousLodTransitions, true);
  assert.equal(resolveRenderEnhancements({ continuousLodTransitions: true }, '?continuousLodTransitions=0').continuousLodTransitions, false);
  assert.equal(resolveRenderEnhancements({}, '?continuousLodTransitions=1').continuousLodTransitions, true);
  assert.throws(() => resolveRenderEnhancements({ continuousLodTransitions: 'yes' }), TypeError);
});
