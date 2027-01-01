import test from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import { settlementSiteDrawn } from '../src/editor/world/settlements/view/SettlementSelection.js';
import { SettlementView } from '../src/editor/world/settlements/view/SettlementView.js';
import { SettlementWorkTurns } from '../src/editor/world/settlements/view/SettlementWorkTurns.js';

// A city's site used to stall forever while terrain streaming spent the whole
// deferred budget: the starved slice's one permitted unit went to the checks
// between stages, so the site and the mesh pool never ran.
test('a starved slice still advances a preparing site after earlier stages exhaust its budget', (t) => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  let siteUnits = 0;
  let dispatched = 0;
  const view = {
    starved: 0,
    turns: new SettlementWorkTurns(),
    dirty: false,
    plans: { advance() { clock += 3; } },
    skyline: { advance() {} },
    sites: new Map([[1, { job: {}, advance(gate) { do { siteUnits += 1; } while (!gate()); return false; } }]]),
    pool: { dispatch() { dispatched += 1; }, advance() { return false; } },
  };
  const starving = () => true;
  SettlementView.prototype.advanceWork.call(view, starving);
  assert.equal(siteUnits, 0, 'the first starved frame waits');
  SettlementView.prototype.advanceWork.call(view, starving);
  assert.equal(siteUnits, 1, 'the second starved frame does one site unit');
  assert.equal(dispatched, 1);
});

// A city's selection pass spans hundreds of frames; the camera moves during it.
// When any motion voided the pass, a walk never handed the massing over to the houses.
test('a walk keeps a finished pass valid; a real turn voids it', () => {
  const camera = (x, yaw) => new Matrix4().compose(new Vector3(x, 1.7, 0),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), new Vector3(1, 1, 1));
  const site = { surfaces: {}, job: null, pavingReady: true,
    buildingCoverage: { complete: true, camera: camera(0, 0), required: new Map() } };
  const view = { cameraMatrix: camera(12, 0.05), pool: { get: () => null } };
  assert.equal(settlementSiteDrawn(view, site), true, 'twelve metres of walking with head sway keep the pass');
  view.cameraMatrix = camera(12, Math.PI / 2);
  assert.equal(settlementSiteDrawn(view, site), false, 'turning to a new street voids it');
  view.cameraMatrix = camera(120, 0);
  assert.equal(settlementSiteDrawn(view, site), false, 'walking on through the town voids it');
});

test('a starved slice installs a finished prototype when earlier work uses the entire slice', (t) => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  let installed = 0;
  const view = {
    starved: 0,
    turns: new SettlementWorkTurns(),
    dirty: false,
    plans: { advance() { clock += 3; } },
    skyline: { advance() {} },
    sites: new Map([[1, { pavingReady: true }]]),
    pool: { dispatch() {}, advance() { installed += 1; return true; } },
  };
  const starving = () => true;
  SettlementView.prototype.advanceWork.call(view, starving);
  assert.equal(installed, 0);
  SettlementView.prototype.advanceWork.call(view, starving);
  assert.equal(installed, 1);
  assert.equal(view.dirty, true);
});

test('settlement selection refreshes after a projection change at a fixed camera pose', () => {
  const camera = new PerspectiveCamera(50, 1, 0.1, 1000);
  const view = { frustum: new Frustum(), viewProjection: new Matrix4(), culledWith: new Matrix4(), culledProjection: new Matrix4() };
  const aim = value => SettlementView.prototype.aim.call(view, value);
  assert.equal(aim(camera), true);
  assert.equal(aim(camera), false);
  camera.aspect = 2;
  camera.updateProjectionMatrix();
  assert.equal(aim(camera), true);
  assert.equal(aim(camera), false);
  assert.equal(aim(null), true);
  assert.equal(view.cameraMatrix, null);
  assert.equal(aim(camera), true);
});

test('a hidden settlement view gives its refined room and worker back', () => {
  let resets = 0;
  const view = Object.assign(Object.create(SettlementView.prototype), {
    enabled: false, root: {}, pavingRoot: {}, skyline: { root: {} }, terrainView: {},
    playableRooms: { reset() { resets += 1; } },
  });
  view.update({ x: 0, z: 0 }, 0);
  assert.equal(resets, 1);
});
