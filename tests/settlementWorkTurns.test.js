import test from 'node:test';
import assert from 'node:assert/strict';
import { SettlementView } from '../src/editor/world/settlements/view/SettlementView.js';
import { settlementSiteDrawn } from '../src/editor/world/settlements/view/SettlementSelection.js';
import { SettlementWorkTurns, starvedSliceMs } from '../src/editor/world/settlements/view/SettlementWorkTurns.js';

test('a starved slice grows with the frame it is cut from, within bounds', () => {
  assert.equal(starvedSliceMs(16, 2), 2);
  assert.ok(starvedSliceMs(400, 2) > 20);
  assert.equal(starvedSliceMs(5000, 2), 40);
});

test('a town whose streets never finish still installs its finished buildings', () => {
  let paved = 0;
  let installed = 0;
  const site = { job: {}, surfaces: {}, advance: () => { paved += 1; return false; } };
  const idle = { advance() {} };
  const view = {
    starved: 0, turns: new SettlementWorkTurns(), sites: new Map([[1, site]]), plans: idle, skyline: idle, dirty: false,
    pool: { dispatch() {}, advance: () => { installed += 1; return true; } },
  };
  for (let frame = 0; frame < 40; frame += 1) SettlementView.prototype.advanceWork.call(view, () => true);
  assert.equal(installed, 10);
  assert.equal(paved, 10);
  assert.ok(view.dirty);
});

test('with nothing to install, the building turn falls to the site', () => {
  let paved = 0;
  const site = { job: {}, surfaces: {}, advance: () => { paved += 1; return false; } };
  const idle = { advance() {} };
  const view = {
    starved: 0, turns: new SettlementWorkTurns(), sites: new Map([[1, site]]), plans: idle, skyline: idle, dirty: false,
    pool: { dispatch() {}, advance: () => false },
  };
  for (let frame = 0; frame < 8; frame += 1) SettlementView.prototype.advanceWork.call(view, () => false);
  assert.equal(paved, 8);
});

test('selection gets extra time only on slow frames', () => {
  const turns = new SettlementWorkTurns();
  assert.equal(turns.beginSelection(0), 0);
  assert.equal(turns.beginSelection(16), 0);
  assert.ok(turns.beginSelection(716) > 30);
});

test('houses replace their silhouettes while the site still builds its rooms and streets', () => {
  const root = {};
  const tier = { meshes: [{ parent: root, visible: true, count: 1 }] };
  const site = { surfaces: {}, job: {}, pavingReady: false, buildingCoverage: { complete: true, camera: null, required: new Map([['house', new Set(['near'])]]) } };
  const view = { root, cameraMatrix: null, pool: { get: () => ({ near: tier }) } };
  assert.equal(settlementSiteDrawn(view, site), true);
  site.buildingCoverage.complete = false;
  assert.equal(settlementSiteDrawn(view, site), false);
});
