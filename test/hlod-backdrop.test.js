import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'js-yaml';
import { backdropPyramid } from '../src/world-partition/BackdropPyramid.js';
import { HlodHorizonCuller } from '../src/world-partition/HlodHorizonCuller.js';
import { resolveWorldPartitionConfig } from '../src/world-partition/WorldPartitionConfig.js';
import { selectHlodOptions } from '../src/world-partition/HlodOptions.js';
import { backdropRevision } from '../src/world-partition/BackdropHorizon.js';
import { drawnHeight, fakeHorizonWorker, horizonMap, polarBackdrop, publishedBackdrop } from './helpers/backdropView.js';

function mesh() {
  const spokes = 32, radii = [128, 256, 512, 768, 1024];
  const positions = [];
  for (const r of radii) for (let i = 0; i < spokes; i++) {
    const theta = 2 * Math.PI * i / spokes;
    positions.push(Math.cos(theta)*r, 100, Math.sin(theta)*r);
  }
  return { positions: Float32Array.from(positions), radii, angularResolution: spokes, mesh: { visible: true },
    builtOriginX: 0, builtOriginZ: 0 };
}

test('published mesh bounds leave the hole, outer rim and low points open', () => {
  const view = mesh();
  const options = { positions: view.positions, spokes: 32, x: 0, z: 0, inner: 128, outer: 1024,
    originX: -1024, originZ: -1024, size: 65, spacing: 32, margin: 4 };
  const full = backdropPyramid(options);
  assert.equal(full.minIn(-10, 10, -10, 10), -Infinity);
  assert.equal(full.minIn(992, 1024, 0, 0), -Infinity);
  assert.equal(full.minIn(500, 530, -20, 20), 96);
  view.positions[2 * 32 * 3 + 1] = -9;
  const cut = backdropPyramid(options);
  assert.equal(cut.minIn(512, 512, 0, 0), -13);
});

test('worker snapshots never detach live buffers or install stale terrain', t => {
  const view = mesh();
  const worker = fakeHorizonWorker(t);
  let revision = 0, calls = 0;
  const culler = new HlodHorizonCuller({ backdrop: () => view, radiusMeters: 512,
    getRevision: () => revision, sampleHeight: () => { calls++; return 0; } });
  const focus = { x: 0, z: 0 };
  culler.advance(focus);
  assert.ok(view.positions.byteLength);
  revision++;
  worker.answer();
  assert.equal(culler.pyramid, null);
  culler.advance(focus);
  worker.answer();
  assert.equal(culler.pyramid.minIn(300, 310, 0, 10), 96);
  assert.equal(calls, 0);
  culler.dispose();
  assert.equal(worker.stopped, 1);
});

for (const vista of [true, false]) {
  test(`${vista ? 'vista' : 'plain'} terrain publishes a map and play never samples a height`, t => {
    const worker = fakeHorizonWorker(t);
    const { view, origin, publish } = publishedBackdrop({ vista });
    assert.equal(Boolean(view.vista), vista);
    let calls = 0, baseTerrainRevision = 0;
    const culler = new HlodHorizonCuller({ backdrop: () => view, demandDriven: true,
      sampleHeight: () => { calls++; return 0; }, getRevision: () => backdropRevision(view, baseTerrainRevision) });
    const eye = { x: 0, y: 400, z: 0 };
    const far = { minX: 1500, maxX: 1600, minY: 0, maxY: 10, minZ: 0, maxZ: 100 };
    const play = (frames = 20) => {
      for (let i = 0; i < frames; i++) {
        culler.isBoxOccluded('far', far, eye);
        culler.advance(eye);
      }
    };
    view.mesh.visible = false; // no backdrop yet
    play();
    assert.equal(worker.jobs.length, 0);
    assert.equal(culler.pyramid, null);

    view.mesh.visible = true;
    play();
    assert.equal(worker.jobs.length, 1, 'one job, however many frames wait for it');
    assert.equal(culler.isBoxOccluded('far', far, eye), false);
    worker.answer();
    assert.ok(culler.pyramid && Number.isFinite(culler.pyramid.minIn(1500, 1600, 0, 100)));
    play();
    assert.equal(worker.jobs.length, 1, 'a current map is kept');

    origin.x = 4096; // the floating origin snaps and the far terrain is rebuilt about it
    const old = culler.pyramid;
    publish();
    play();
    assert.equal(worker.jobs.length, 2);
    worker.answer();
    assert.notEqual(culler.pyramid, old);

    baseTerrainRevision++;
    play();
    worker.worker.onerror(); // and when the worker dies, nothing takes over
    play();
    assert.equal(culler.isBoxOccluded('far', far, eye), false);
    assert.equal(calls, 0);
    assert.equal(culler.buildJob, null);
    view.dispose();
  });
}

test('without a worker the culler stays idle, while offline builds still sample', () => {
  let calls = 0;
  const view = polarBackdrop({ heightAt: () => 10 });
  const culler = new HlodHorizonCuller({ backdrop: () => view, radiusMeters: 512,
    sampleHeight: () => { calls++; return 0; }, getRevision: () => backdropRevision(view) });
  assert.equal(culler.advance({ x: 0, z: 0 }), false);
  assert.equal(calls, 0);
  assert.ok(culler.buildNow({ x: 0, z: 0 }));
  assert.ok(calls > 0);
});

test('a revision that outruns the worker neither restarts it nor wastes the finished map', t => {
  const worker = fakeHorizonWorker(t);
  const view = polarBackdrop({ heightAt: () => 10 });
  const culler = new HlodHorizonCuller({ backdrop: () => view, getRevision: () => backdropRevision(view, 3) });
  const focus = { x: 0, z: 0 };
  for (let i = 0; i < 10; i++) {
    view.geometry.attributes.position.version++;
    culler.advance(focus);
  }
  assert.equal(worker.started, 1);
  assert.equal(worker.jobs.length, 1);
  worker.answer();
  assert.equal(culler.pyramid, null, 'made from a mesh that is gone');
  culler.advance(focus);
  worker.answer();
  assert.ok(culler.pyramid);
  assert.equal(worker.started, 1);
  assert.equal(worker.stopped, 0);

  // Hidden and shown again (inside a house) it is the same mesh: the map counts again at once.
  view.mesh.visible = false;
  assert.notEqual(culler.pyramidRevision, culler.getRevision());
  culler.advance(focus);
  view.mesh.visible = true;
  assert.equal(culler.pyramidRevision, culler.getRevision());
  assert.equal(worker.jobs.length, 2);
});

test('the map never lies above the terrain drawn for any camera, whichever way the relief lifts', t => {
  let seed = 1;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const signs = { up: 0, down: 0 };
  let naive = 0;
  const world = (vista, x, z) => publishedBackdrop({ vista, origin: { x, z } }).view;
  // Relief that lowers as often as it raises: a border's continuation may lie below the plain ground.
  const both = polarBackdrop({ heightAt: (x, z) => 40 * Math.sin(x / 500) * Math.cos(z / 700),
    liftAt: (x, z) => 90 * Math.sin(x / 800 + z / 600), outer: 9000 });
  for (const view of [world(true, 0, 0), world(true, 7000, 1500), world(true, 11000, -2000), world(false, 7000, 1500), both]) {
    // The window's centre trails the origin by up to its snap threshold.
    const center = { x: view.builtOriginX + 2048, z: view.builtOriginZ - 1024 };
    const { pyramid, job } = horizonMap(t, view, center);
    for (const lift of job.lifts ?? []) {
      if (lift > 1) signs.up++;
      if (lift < -1) signs.down++;
    }
    const unlifted = job.lifts ? backdropPyramid({ ...job, lifts: null }) : null;
    let covered = 0;
    for (let i = 0; i < 6000; i++) {
      const px = center.x + (random() - 0.5) * 7168, pz = center.z + (random() - 0.5) * 7168;
      const camera = { x: center.x + (random() - 0.5) * 16000, z: center.z + (random() - 0.5) * 16000 };
      const floor = pyramid.minIn(px, px, pz, pz);
      const drawn = drawnHeight(view, px, pz, camera);
      if (floor === -Infinity) continue;
      covered++;
      assert.ok(floor <= drawn, `${floor} over ${drawn} at ${px},${pz}`);
      if (unlifted?.minIn(px, px, pz, pz) > drawn) naive++;
    }
    assert.ok(covered > 4000);
    view.dispose?.();
  }
  assert.ok(signs.up > 0 && signs.down > 0, 'relief that raises and relief that lowers were both covered');
  assert.ok(naive > 0, 'the undropped relief would have hidden visible things');
});

test('a vista map stops at the split, where the rows stop being regular', t => {
  const view = polarBackdrop({ heightAt: () => 50, liftAt: () => 0 });
  view.vista.split = 20;
  const { job, pyramid } = horizonMap(t, view, { x: 0, z: 0 });
  assert.equal(job.positions.length, 21 * view.angularResolution * 3);
  assert.equal(job.lifts.length, 21 * view.angularResolution);
  assert.equal(job.outer, view.radii[20]);
  assert.equal(pyramid.minIn(view.radii[20], view.radii[20], 0, 0), -Infinity);
  assert.equal(view.positions.length, 60 * view.angularResolution * 3, 'the live mesh keeps its buffers');
});

test('an eye below the coarse far mesh is never told that something is hidden', t => {
  const worker = fakeHorizonWorker(t);
  // A gorge the mesh bridges: eye and target both stand under it, and nothing drawn is between them.
  const view = polarBackdrop({ heightAt: () => 100 });
  const culler = new HlodHorizonCuller({ backdrop: () => view, getRevision: () => backdropRevision(view) });
  const target = { minX: 2000, maxX: 2100, minY: 20, maxY: 40, minZ: -50, maxZ: 50 };
  culler.advance({ x: 0, z: 0 });
  worker.answer();
  assert.equal(culler.isBoxOccluded('gorge', target, { x: 400, y: 20, z: 0 }), false);
  assert.equal(culler.isBoxOccluded('gorge', target, { x: 400, y: 103, z: 0 }), true, 'from above the mesh hides it');
  assert.equal(culler.isBoxOccluded('gorge', target, { x: 400, y: 20, z: 0 }), false);
  assert.equal(culler.isBoxOccluded('gorge', target, { x: 0, y: 20, z: 0 }), true, 'the hole has no mesh overhead');
});

test('YAML defaults and QA option isolation', () => {
  const yaml = load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8'));
  const config = resolveWorldPartitionConfig(yaml.worldPartition, yaml.world);
  const defaults = config.hlod.options;
  const all = selectHlodOptions(defaults, 'all');
  for (const key of ['regional','backdropWorker','publishedHandoff','demandHorizon','bakedMaterials','adaptive']) {
    // On by the user's decision of 2026-12-19 (queue item 64), except publishedHandoff, off
    // after its native gate drew stand slabs over near forest.
    assert.equal(defaults[key], key !== 'publishedHandoff');
    assert.equal(all[key], true);
    assert.equal(selectHlodOptions(all, 'none')[key], false);
  }
  assert.equal(selectHlodOptions(all, 'regional,adaptive').bakedMaterials, false);
  assert.equal(selectHlodOptions(defaults, 'regional').adaptive, false);
  assert.throws(() => selectHlodOptions(defaults, 'unrecognized'));
});
