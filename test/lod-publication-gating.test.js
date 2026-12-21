import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChunkLodPlan } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import {
  acknowledgeContinuousLodPublication,
  advanceContinuousLodTransition as advance,
  AWAITING_PUBLICATION_FADE,
} from '../src/editor/stylized/lod/continuousLodTransition.js';
import { acknowledgeLodPublication } from '../src/editor/stylized/lod/lodPublicationAcknowledgement.js';
import { stepViewRebuild } from '../src/editor/stylized/StagedViewRebuild.js';
import { sampleLodPlans } from '../src/editor/performance/qa/LodBaselineDiagnostics.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

const GATED = Object.freeze({ gated: true, publicationTimeoutMs: 2000 });
const DURATION = 1000;

function gatedPair(timestamp = 0) {
  const near = advance(null, 'near', -2000, DURATION);
  const settled = advance(near, 'near', -500, DURATION);
  return advance(settled, 'proxy', timestamp, DURATION, GATED);
}

test('a gated pair spends no fade time until its publication is acknowledged', () => {
  const started = gatedPair(0);
  assert.equal(started.awaitingPublication, true);
  assert.deepEqual(started.representations.map(rep => [rep.band, rep.fade]),
    [['near', 1], ['proxy', AWAITING_PUBLICATION_FADE]], 'B is written into the publication, invisibly');
  const waited = advance(started, 'proxy', 900, DURATION, GATED);
  assert.equal(waited.coverage, 0, 'a budget wait spends nothing');
  const acknowledged = acknowledgeContinuousLodPublication(waited, waited.pairId);
  assert.equal(acknowledged.awaitingPublication, false);
  const fading = advance(acknowledged, 'proxy', 1150, DURATION, GATED);
  assert.ok(Math.abs(fading.coverage - 0.25) < 1e-9, 'the fade runs from the commit, not from selection');
});

test('only the pair a publication carried is acknowledged', () => {
  const first = gatedPair(0);
  const reversed = advance(first, 'near', 10, DURATION, GATED);
  assert.equal(reversed.complete, true, 'turning back before B was drawn settles at A at once');
  const second = advance(reversed, 'proxy', 20, DURATION, GATED);
  assert.notEqual(second.pairId, first.pairId);
  assert.equal(acknowledgeContinuousLodPublication(second, first.pairId), second, 'a superseded commit is ignored');
  assert.equal(acknowledgeContinuousLodPublication(second, second.pairId).awaitingPublication, false);
});

test('a publication that never commits times out and is counted, not treated as ready', () => {
  const before = PerfCounters.get('lodTransitionPublicationTimeouts');
  const started = gatedPair(0);
  const late = advance(started, 'proxy', 2500, DURATION, GATED);
  assert.equal(late.awaitingPublication, false);
  assert.equal(PerfCounters.get('lodTransitionPublicationTimeouts') - before, 1);
  const fading = advance(late, 'proxy', 2600, DURATION, GATED);
  assert.ok(fading.coverage > 0);
});

test('a third band while waiting starts the new pair from A without overlapping', () => {
  const started = gatedPair(0);
  const retargeted = advance(started, 'impostor', 100, DURATION, GATED);
  assert.equal(retargeted.from, 'near');
  assert.equal(retargeted.target, 'impostor');
  assert.equal(retargeted.awaitingPublication, true);
  assert.equal(retargeted.representations.length, 2);
});

// One chunk centred at (32, -32); 14 m objects project ~8729 / distance pixels.
function planner(states, anchors = () => ({ x: 32, y: 0, z: -32 })) {
  return (distance, timestamp) => buildChunkLodPlan({
    focus: { chunkX: 0, chunkZ: 0 }, radius: 0, chunkWorldSize: 64,
    floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
    camera: { position: { x: 32, y: 7, z: -32 + distance }, fov: 60, zoom: 1 },
    viewportHeight: 720, objectHeight: 14,
    thresholds: { nearPixels: 150, proxyPixels: 80, impostorPixels: 50, clusterPixels: 0, hysteresisRatio: 0.2 },
    radii: { meshRadius: 9, proxyRadius: 10, impostorRadius: 11, clusterRadius: 12 },
    transitionStates: states, timestamp, transitionMs: 300,
    positionForChunk: anchors, continuous: true,
  });
}

test('chunk plans gate by default when continuous and carry the pair for the commit', () => {
  const states = new Map();
  const plan = planner(states);
  plan(20, 0);
  const first = states.get('0:0');
  assert.equal(first.awaitingPublication, true);
  const committed = plan(20, 200);
  assert.equal(states.get('0:0').coverage, 0);
  assert.equal(committed.entries[0].lodPair, first.pairId);
  assert.equal(acknowledgeLodPublication(states, committed.entries), 1);
  plan(20, 350);
  assert.ok(Math.abs(states.get('0:0').coverage - 0.5) < 1e-9);
  const settled = plan(20, 1000);
  assert.equal(settled.entries[0].lodPair, undefined);
  assert.equal(acknowledgeLodPublication(states, settled.entries), 0);
});

test('a staged rebuild acknowledges the pairs of the plan it commits', () => {
  const states = new Map();
  const plan = planner(states)(20, 0);
  const view = { chunkLodStates: states, terrainView: null };
  const job = { updateKey: 'k', plan };
  const completed = stepViewRebuild(view, job, null, function* build() { return true; });
  assert.equal(completed, true);
  assert.equal(states.get('0:0').awaitingPublication, false);
});

test('a chunk settled at culled without data waits for data instead of being held invisible', () => {
  // The grassland collision stall (eefa7b3a): a far chunk settles at culled while its
  // manifest is absent; after a cut brings it close, holding that state hid it from the
  // tree manifest demand, so the collision chunk waiting on that manifest never became ready.
  const states = new Map();
  const plan = planner(states, () => null);
  plan(400, 0);
  assert.equal(states.get('0:0').target, 'culled');
  assert.equal(states.get('0:0').complete, true);
  const close = plan(20, 100);
  const state = states.get('0:0');
  assert.equal(state.waitingForData, true);
  assert.ok(close.entries[0].representations.some(rep => rep.band !== 'culled' && rep.fade > 0),
    'a waiting entry still counts as visible for manifest demand');
});

test('diagnostics report pairs waiting for their publication', () => {
  const states = new Map();
  planner(states)(20, 0);
  const { layers } = sampleLodPlans({ treeView: { chunkLodStates: states } }, 400);
  assert.equal(layers.tree.pendingPublication, 1);
  assert.equal(layers.tree.maxPendingPublicationAgeMs, 400);
  assert.equal(layers.tree.overlapping, 0, 'the invisible B is not an overlap');
});
