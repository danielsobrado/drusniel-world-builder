import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';

import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { ITERATOR_PENDING } from '../src/editor/stylized/ResumableIterator.js';
import { stepViewRebuild } from '../src/editor/stylized/StagedViewRebuild.js';
import { StylizedBushView } from '../src/editor/stylized/StylizedBushView.js';
import { StylizedRockView } from '../src/editor/stylized/StylizedRockView.js';
import { StylizedTreeView } from '../src/editor/stylized/StylizedTreeView.js';
import { InstanceAnchor } from '../src/editor/stylized/lod/InstanceAnchor.js';

const CHUNK = 128;
const counter = name => PerfCounters.get(`lodTransition${name}`);

function surfaceConfig() {
  const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
  config.enhancements = { continuousLodTransitions: true };
  return config;
}

function terrain() {
  return {
    scene: new THREE.Scene(), getCanonicalHeight: () => 0, chunkWorldSize: CHUNK, viewportHeight: 1080,
    worldStore: { chunkSize: 64, tileSize: 2, generatorConfig: { seed: 7 } },
    floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
    focusChunk: { chunkX: 0, chunkZ: 0 }, focusChunkKey: '0:0', renderer: {},
  };
}

const tracker = () => ({ revision: 0, signature: () => '', windowSignature: () => 'w' });

/** A real view whose rebuild waits on `gate.open`, as one waits on manifests and first draws. */
function waitingView(kind) {
  const terrainView = terrain();
  const gate = { open: true, started: 0 };
  let view;
  if (kind === 'tree') {
    const chunkLodStates = new Map();
    view = Object.assign(Object.create(StylizedTreeView.prototype), {
      time: { value: 0 }, terrainView, config: surfaceConfig(), revisionTracker: tracker(), chunkLodStates,
      root: new THREE.Group(), instanceAnchor: new InstanceAnchor(), prototypeHeight: 14, impostorVersion: 0,
      lodRebuildIntervalMs: 0, impostorBatches: [], lastUpdateKey: null, pendingLodRebuild: null,
      manifestStore: { version: 0, lodAnchor: (x, z) => ({ x: (x + 0.5) * CHUNK, y: 0, z: -(z + 0.5) * CHUNK }),
        get: () => [], schedule() {}, setActive() {}, flush: () => ({ completed: 0, remaining: 0 }) },
    });
  } else {
    const View = kind === 'rock' ? StylizedRockView : StylizedBushView;
    view = new View({ config: surfaceConfig(), terrainView, revisionTracker: tracker() });
    view.prototypes = [{}];
    view.prototypeHeight = 2;
    if (kind === 'rock') view.beginFrame = () => {};
  }
  const pending = kind === 'tree' ? 'pendingLodRebuild' : 'pendingRebuild';
  const camera = { position: { x: 64, y: 2, z: -64 }, fov: 68, zoom: 1 };
  const frame = timestamp => {
    view.update(timestamp, camera);
    stepViewRebuild(view, view[pending], null, function* rebuild() {
      gate.started += 1;
      while (!gate.open) yield ITERATOR_PENDING;
      return true;
    }, pending);
  };
  const cross = () => {
    terrainView.focusChunk = { chunkX: 0, chunkZ: 1 };
    terrainView.focusChunkKey = '0:1';
    camera.position.z -= CHUNK;
  };
  const waiting = () => [...view.chunkLodStates.values()].filter(state => state.awaitingPublication).length;
  const active = () => [...view.chunkLodStates.values()].filter(state => !state.complete).length;
  return { view, gate, frame, cross, waiting, active };
}

for (const kind of ['rock', 'bush', 'tree']) {
  test(`${kind} fades wait for a publication slower than the timeout, then fade from its commit`, () => {
    const { gate, frame, cross, waiting, active } = waitingView(kind);
    let now = 0;
    const run = until => { for (; now < until; now += 20) frame(now); };
    run(2000);
    assert.equal(active(), 0, 'the first window has settled');

    gate.open = false;
    cross();
    const before = { timeouts: counter('PublicationTimeouts'), acknowledged: counter('PublicationsAcknowledged') };
    run(2020);
    const pairs = waiting();
    assert.ok(pairs > 0, 'crossing a chunk border starts pairs');
    // `chunk-cross` on laptop-rtx5050: the rock rebuild was still waiting on manifests 3.9 s after the border.
    run(6000);
    assert.equal(counter('PublicationTimeouts') - before.timeouts, 0, 'a rebuild in progress is not a lost publication');
    assert.equal(waiting(), pairs);

    gate.open = true;
    run(6040);
    assert.equal(counter('PublicationsAcknowledged') - before.acknowledged, pairs);
    assert.equal(waiting(), 0);
    run(8000);
    assert.equal(active(), 0, 'the fades finish after the commit');
    assert.equal(counter('PublicationTimeouts') - before.timeouts, 0);
  });
}

test('a pair that turned back and returned is acknowledged by the identical publication already staged', () => {
  const { view, gate, frame, waiting } = waitingView('rock');
  let now = 0;
  const run = until => { for (; now < until; now += 20) frame(now); };
  run(2000);
  const near = view.terrainView.viewportHeight;
  const before = { timeouts: counter('PublicationTimeouts'), started: gate.started };
  gate.open = false;
  view.terrainView.viewportHeight = near / 40; // away: every near rock becomes a proxy
  run(2200);
  const pairs = waiting();
  assert.ok(pairs > 0);
  view.terrainView.viewportHeight = near;
  run(2400);
  assert.equal(waiting(), 0, 'turned back before anything was drawn');
  view.terrainView.viewportHeight = near / 40;
  run(2600);
  assert.equal(waiting(), pairs, 'new pairs, same rows');
  assert.equal(gate.started - before.started, 1, 'the first rebuild is still the staged one');
  gate.open = true;
  run(2620);
  assert.equal(waiting(), 0, 'the commit published exactly the rows the new pairs wait for');
  run(6000);
  assert.equal(counter('PublicationTimeouts') - before.timeouts, 0);
});
