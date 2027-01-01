import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { perfMeasurementFailures } from '../scripts/lib/perf-preparation-gates.mjs';
import { PerfQaHarness } from '../src/editor/performance/qa/PerfQaHarness.js';
import { parseQaParams } from '../src/editor/performance/qa/parseQaParams.js';
import { TavernWalk, tavernRoute } from '../src/editor/performance/qa/tavern/TavernWalk.js';

const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json'));
const settings = yaml.load(readFileSync('config/qa/marlne-tavern.yaml', 'utf8'));
const spec = yaml.load(readFileSync('config/qa/marlne-walk.yaml', 'utf8'));
const route = tavernRoute(control, settings, 'open');

test('Marlne requires the frozen route and normal walking with a settled start', () => {
  const config = parseQaParams('?qa=marlne-tavern&explorationBoost=1&speed=run&settle=0');
  assert.equal(config.settle, true);
  assert.equal(config.explorationBoost, false);
  assert.equal(config.running, false);
  assert.deepEqual(config.keys, []);
  for (const key of ['yaw', 'x', 'warmupFrames', 'capture']) {
    assert.throws(() => parseQaParams('?qa=marlne-tavern&' + key + '=1'), /frozen spawn/);
  }
  assert.throws(() => tavernRoute(control, settings, 'unknown'), /Invalid/);
  assert.throws(() => new TavernWalk(route, { ...spec, arrivalMetres: 4 }), /settings/);
  assert.deepEqual(tavernRoute(control, settings, 'control').path, route.path);
  assert.deepEqual(tavernRoute(control, settings, 'closed').path, route.path);
  assert.deepEqual(tavernRoute(control, settings, 'surfaces').path, route.path);
  assert.deepEqual(tavernRoute(control, settings, 'frame').path, route.path);
  assert.deepEqual(tavernRoute(control, settings, 'joinery').path, route.path);
});

test('a blocked or discontinuous walk fails without advancing past the obstacle', () => {
  const blocked = new TavernWalk(route, spec);
  const [spawn, next] = route.path;
  const ahead = Math.atan2(spawn.x - next.x, spawn.z - next.z);
  blocked.update(spawn, ahead, 0);
  blocked.update(spawn, ahead, 2000);
  assert.match(blocked.failure, /Stalled/);
  assert.equal(blocked.visits.length, 1);
  const jumped = new TavernWalk(route, spec);
  jumped.update(spawn, 0, 0);
  jumped.update(route.path[1], 0, 16);
  assert.match(jumped.failure, /Discontinuous/);
  assert.equal(jumped.report([]).complete, false);
  const missed = new TavernWalk(route, spec);
  missed.update(route.path[1], 0, 0);
  assert.match(missed.failure, /Wrong spawn/);
});

function simulation(variant, ready = true) {
  const journey = tavernRoute(control, settings, variant);
  let origin = { x: 0, z: 0 }, position, yaw, keys, speed, teleports = 0;
  const terrainView = {
    floatingOrigin: { getState: () => origin, toCanonical: (x, z) => ({ x: x + origin.x, z: z + origin.z }) },
    worldStore: {},
    settlementQaRoute: {
      spawn: journey.path[0], yawDegrees: 0, pitchDegrees: -8,
      settlementFixture: { variant, fov: 68, path: journey.path, walk: spec },
      indoorWalk: { create: () => new TavernWalk(journey, spec), ready: () => ready,
        lightingStable: () => true, lightingStatus: () => ({ environment: true }) },
    },
  };
  const collision = { active: true, ready: true, blocked: false };
  const playerController = {
    camera: { fov: 68, near: 0.5, far: 10000, aspect: 16 / 9 },
    speedMode: { pinSpeeds: value => { speed = value?.walkSpeed; }, setActive() {} },
    setHarnessKeys: codes => { keys = codes; }, setHarnessActive() {},
    setPose: pose => { position = { x: pose.x, z: pose.z }; yaw = pose.yaw; teleports++; },
    set yaw(value) { yaw = value; }, applyCameraState() {},
    getStatus: () => ({ position, yaw, collision, enabled: true, grounded: true, harnessActive: true }),
    collisionRuntime: { getStatus: () => collision },
  };
  const harness = PerfQaHarness.fromLocation({ playerController, terrainView, viewModeController: { enterWalkMode() {} } },
    '?qa=marlne-tavern&warmup=0&settleTimeout=2&download=0');
  harness.start();
  let time = harness.phaseStartedAt;
  for (let frame = 0; frame < 3000 && harness.status === 'running'; frame++) {
    const dt = frame % 17 === 0 ? 65 : 1000 / 60;
    time += dt;
    if (frame === 170) {
      origin = { x: -173280, z: -36140 };
      position.x -= origin.x;
      position.z -= origin.z;
    }
    harness.beginFrame(time);
    if (keys.includes('KeyW')) {
      position.x -= Math.sin(yaw) * speed * Math.min(dt / 1000, 0.05);
      position.z -= Math.cos(yaw) * speed * Math.min(dt / 1000, 0.05);
    }
    harness.endFrame();
  }
  assert.equal(harness.status, 'done');
  assert.equal(teleports, 1);
  assert.deepEqual(keys, []);
  return harness.getReport();
}

test('perf harness traverses every waypoint across origin shifts and irregular frames', () => {
  for (const variant of ['control', 'closed', 'open', 'surfaces', 'joinery', 'frame', 'store']) {
    const report = simulation(variant);
    const { tavern } = report;
    assert.equal(tavern.complete, true, tavern.failure);
    assert.equal(tavern.visits.length, variant === 'store' ? 13 : 11);
    assert.ok(tavern.sections.stationary.frames > 100);
    assert.ok(Math.abs(tavern.sections.entry.maxMs - 65) < 1e-9);
    assert.ok(tavern.sections.exit.over50ms > 0);
    assert.equal(report.scenario.settle.settled, true);
    assert.equal(report.scenario.settlementFixture.variant, variant);
    const valid = { ...report, collision: { enabled: true, gate: { readinessPassed: true } } };
    assert.deepEqual(perfMeasurementFailures(valid, variant), []);
    assert.match(perfMeasurementFailures(valid, 'wrong').join(), /wrong Marlne/);
    assert.ok(tavern.worstErrorMetres <= spec.arrivalMetres);
    assert.ok(tavern.lighting.environment);
    assert.equal(tavern.camera.near, 0.5);
    const incomplete = { ...valid, tavern: { ...tavern, visits: [] } };
    assert.match(perfMeasurementFailures(incomplete).join(), /incomplete tavern/);
  }
});

test('missing tavern meshes fail the settle gate and invalidate the report', () => {
  const report = simulation('open', false);
  assert.equal(report.scenario.settle.settled, false);
  assert.equal(report.tavern.complete, false);
  assert.ok(perfMeasurementFailures(report).length);
});
