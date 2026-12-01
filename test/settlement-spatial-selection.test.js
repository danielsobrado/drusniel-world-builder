import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { settlementSelectionJob } from '../src/editor/world/settlements/view/SettlementSelection.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

function fakeTier() {
  const geometry = new THREE.BufferGeometry();
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 256);
  mesh.count = 0;
  mesh.visible = true;
  mesh.geometry.setAttribute('instanceDither', new THREE.InstancedBufferAttribute(new Float32Array(256 * 2), 2));
  mesh.geometry.setAttribute('instanceVariation', new THREE.InstancedBufferAttribute(new Float32Array(256), 1));
  mesh.geometry.setAttribute('instanceBiomeLook', new THREE.InstancedBufferAttribute(new Float32Array(256 * 4), 4));
  return { meshes: [mesh], capacity: 256, publication: null };
}

function makeView(placements) {
  const root = new THREE.Group();
  const near = fakeTier();
  const far = fakeTier();
  root.add(near.meshes[0], far.meshes[0]);
  const entry = { key: 'oak|nordic|house:0', state: 'ready', near, far };
  const site = {
    id: 1,
    surfaces: {},
    pavingReady: true,
    job: null,
    biomeLook: [1, 1, 1, 0],
    plan: { profile: { style: { key: 'nordic' } }, buildings: placements },
    placements,
  };
  return {
    root,
    origin: { x: 0, z: 0 },
    sites: new Map([[1, site]]),
    rows: new Map(),
    culls: false,
    pool: {
      request: () => entry,
      get: () => entry,
      tier: (_entry, band) => entry[band],
      publications: { completeRows() {} },
    },
  };
}

function makePlacement(x, z) {
  const matrix = new THREE.Matrix4().makeTranslation(x, 0, z);
  return {
    x,
    y: 0,
    z,
    small: false,
    kind: 'house',
    variant: 0,
    key: 'oak|nordic|house:0',
    seed: 0.5,
    shown: 0,
    near: { matrix, fade: 0, seed: 0.5, ditherDirection: 1, colorVariation: 1 },
    far: { matrix, fade: 0, seed: 0.5, ditherDirection: -1, colorVariation: 1 },
  };
}

function drain(iterator) {
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

const SETTINGS = { nearIn: 70, nearOut: 84, smallRange: 95, farRange: 1500, fadeSeconds: 0.35 };

test('spatial partitioning classifies near cells before far cells even when near placements are at the end', () => {
  // Put 64 far buildings first, then 4 near buildings at the end of the array.
  const placements = [];
  for (let i = 0; i < 64; i += 1) placements.push(makePlacement(350 + (i % 8) * 10, 350 + Math.floor(i / 8) * 10));
  for (let i = 0; i < 4; i += 1) placements.push(makePlacement(10 + i * 5, 10));
  const view = makeView(placements);
  const job = settlementSelectionJob(view, { x: 0, z: 0 }, 1000, SETTINGS);
  // First slice (32 placements) should already classify the 4 near buildings.
  job.next();
  const nearPlacements = placements.slice(64);
  assert.ok(nearPlacements.every((p) => p.nearClock?.target === 1), 'near buildings classified in the first slice');
  drain(job);
});

test('incremental selection skips settled far cells without retiring their rows and refreshes after farCellRefreshMetres', () => {
  PerfCounters.reset();
  const placements = [
    makePlacement(20, 0),   // near
    makePlacement(400, 0),  // far
    makePlacement(420, 0),  // far
  ];
  const view = makeView(placements);
  // Pass 1 (full): starts fade-in on all 3 placements.
  drain(settlementSelectionJob(view, { x: 0, z: 0 }, 1000, SETTINGS, null, { fullPass: true }));
  // Pass 2 (full, after fade settles): settles all placements to static and marks buildingCoverage complete.
  drain(settlementSelectionJob(view, { x: 0, z: 0 }, 2000, SETTINGS, null, { fullPass: true }));
  const rows = view.rows.get('oak|nordic|house:0');
  assert.equal(rows.storage.indices.near.size, 1);
  assert.equal(rows.storage.indices.far.size, 2);
  assert.equal(PerfCounters.get('settlementFadeSnaps'), 0);

  // Pass 3 (incremental, moved 4 m): far cells are skipped, near cell is visited, far rows stay intact.
  PerfCounters.reset();
  drain(settlementSelectionJob(view, { x: 4, z: 0 }, 2500, SETTINGS, null, { fullPass: false }));
  assert.ok(PerfCounters.get('settlementFarCellsSkipped') >= 1, 'far cell should be skipped');
  assert.equal(PerfCounters.get('settlementPlacementsEvaluated'), 1, 'only the near placement should be evaluated');
  assert.equal(rows.storage.indices.far.size, 2, 'far rows must not be retired during a near-only pass');

  // Pass 4 (moved 30 m >= farCellRefreshMetres=24): automatically promotes to full pass.
  PerfCounters.reset();
  drain(settlementSelectionJob(view, { x: 30, z: 0 }, 3000, SETTINGS, null, { fullPass: false }));
  assert.equal(PerfCounters.get('settlementFarCellsSkipped'), 0, 'far cell must be revisited after moving >= 24 m');
  assert.equal(PerfCounters.get('settlementPlacementsEvaluated'), 3);
});

test('settlementFadeSnaps counts zero-duration snaps and settlementLodSwitches counts near/far transitions', () => {
  PerfCounters.reset();
  const placements = [makePlacement(50, 0)];
  const view = makeView(placements);
  // Start near with normal fade duration -> 0 snaps.
  drain(settlementSelectionJob(view, { x: 0, z: 0 }, 1000, SETTINGS));
  assert.equal(PerfCounters.get('settlementFadeSnaps'), 0);
  // Move out past nearOut (84 m) with normal fade -> 1 LOD switch, 0 snaps.
  drain(settlementSelectionJob(view, { x: 150, z: 0 }, 2000, SETTINGS));
  assert.equal(PerfCounters.get('settlementLodSwitches'), 1);
  assert.equal(PerfCounters.get('settlementFadeSnaps'), 0);
  // Move back inside nearIn with fadeSeconds = 0 -> increments settlementFadeSnaps.
  drain(settlementSelectionJob(view, { x: 50, z: 0 }, 3000, { ...SETTINGS, fadeSeconds: 0 }));
  assert.ok(PerfCounters.get('settlementFadeSnaps') > 0);
});

test('far cell with a completed timed fade is visited once to settle to static before being skipped', () => {
  PerfCounters.reset();
  const placements = [makePlacement(20, 0), makePlacement(400, 0)];
  const view = makeView(placements);
  const site = view.sites.get(1);
  // Pass 1 (full): starts timed fade-in on both cells (far cell has hasTimedFade = true).
  drain(settlementSelectionJob(view, { x: 0, z: 0 }, 1000, SETTINGS, null, { fullPass: true }));
  // Mark coverage complete artificially to simulate a partial pass right after fade ends.
  site.buildingCoverage = { camera: null, complete: true, required: new Map() };
  // Pass 2 (incremental at t=2000, after 0.35s fade finished): far cell MUST still be visited once to settle static!
  PerfCounters.reset();
  drain(settlementSelectionJob(view, { x: 2, z: 0 }, 2000, SETTINGS, null, { fullPass: false }));
  assert.equal(PerfCounters.get('settlementFarCellsSkipped'), 0, 'far cell must settle to static before being skipped');
  assert.equal(placements[1].sent.far, 1, 'far placement settled to static 1');
  // Pass 3 (incremental at t=2500): now that it settled to static, the far cell IS skipped.
  PerfCounters.reset();
  drain(settlementSelectionJob(view, { x: 4, z: 0 }, 2500, SETTINGS, null, { fullPass: false }));
  assert.equal(PerfCounters.get('settlementFarCellsSkipped'), 1, 'settled far cell is now skipped');
});
