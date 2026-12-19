import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'js-yaml';
import { backdropPyramid } from '../src/world-partition/BackdropPyramid.js';
import { HlodHorizonCuller } from '../src/world-partition/HlodHorizonCuller.js';
import { resolveWorldPartitionConfig } from '../src/world-partition/WorldPartitionConfig.js';
import { selectHlodOptions } from '../src/world-partition/HlodOptions.js';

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
  let worker, revision = 0, calls = 0;
  const previous = globalThis.Worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(data, transfer) { this.snapshot = structuredClone(data, { transfer }); }
    terminate() { this.stopped = true; }
    publish() { this.onmessage({ data: { pyramid: structuredClone(backdropPyramid(this.snapshot)), ms: 1 } }); }
  };
  t.after(() => { if (previous) globalThis.Worker = previous; else delete globalThis.Worker; });
  const culler = new HlodHorizonCuller({ backdrop: () => view, radiusMeters: 512,
    getRevision: () => revision, sampleHeight: () => { calls++; return 0; } });
  const focus = { x: 0, z: 0 };
  culler.advance(focus);
  assert.ok(view.positions.byteLength);
  revision++;
  worker.publish();
  assert.equal(culler.pyramid, null);
  culler.advance(focus);
  worker.publish();
  assert.equal(culler.pyramid.minIn(300, 310, 0, 10), 96);
  assert.equal(calls, 0);
  culler.dispose();
  assert.ok(worker.stopped);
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
