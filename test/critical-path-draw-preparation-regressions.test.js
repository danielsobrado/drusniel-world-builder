import assert from 'node:assert/strict';
import test from 'node:test';
import { StreamedDrawPreparation } from '../src/render/preparation/StreamedDrawPreparation.js';
import { DeferredDrawWarmup } from '../src/render/preparation/DeferredDrawWarmup.js';
import { StagedGeometryVariants } from '../src/render/preparation/StagedGeometryVariants.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

function preparationFixture() {
  const preparation = Object.assign(Object.create(StreamedDrawPreparation.prototype), {
    settings: { enabled: true },
    prepared: new WeakSet(),
    preparedVariants: new WeakMap(),
    bypassedVariants: new WeakMap(),
    firstUsePending: new WeakSet(),
    pending: new Set(),
    compiling: new Map(),
    compileJobs: new Set(),
    activePipelines: new Set(),
    compilingMaterials: new Map(),
    inFlightPipelineDraws: 0,
    geometryVariants: new StagedGeometryVariants(),
    stagedMaterials: new Map(),
    critical: new Set(),
    speculative: new Set(),
    uploadEstimate: { mark() {} },
    enqueuedAt: null,
  });
  const mesh = { material: {}, geometry: {} };
  return { preparation, mesh };
}

test('rejected material compilation uses bypass without claiming prepared or speculative success', () => {
  const { preparation, mesh } = preparationFixture();
  const material = {};
  preparation.stagedMaterials.set(mesh, material);
  preparation.speculative.add(mesh);
  const completed = PerfCounters.get('streamedDrawsPrepared');
  const warmed = PerfCounters.get('streamedDrawsWarmedSpeculatively');
  const failed = PerfCounters.get('streamedDrawAsyncFailedDraws');
  preparation.publish(mesh, material, false);
  assert.equal(preparation.isMaterialReady(mesh, material), true, 'preserve explicit fallback policy');
  assert.equal(preparation.isMaterialPrepared(mesh, material), false);
  assert.equal(preparation.stagedMaterials.has(mesh), false);
  assert.equal(preparation.speculative.has(mesh), false);
  assert.equal(PerfCounters.get('streamedDrawsPrepared'), completed);
  assert.equal(PerfCounters.get('streamedDrawsWarmedSpeculatively'), warmed);
  assert.equal(PerfCounters.get('streamedDrawAsyncFailedDraws'), failed + 1);
});

test('failed geometry preparation never promotes the alternate geometry or bypasses its material', () => {
  const { preparation, mesh } = preparationFixture();
  const material = mesh.material, geometry = {};
  preparation.markPrepared(mesh, material);
  preparation.geometryVariants.request(mesh, material, geometry);
  preparation.stagedMaterials.set(mesh, material);
  preparation.publish(mesh, material, false);
  assert.equal(preparation.geometryVariants.status(mesh, material, geometry), 'failed');
  assert.equal(preparation.isMaterialPrepared(mesh, material), true, 'keep previously valid material');
  assert.equal(preparation.bypassedVariants.get(mesh), undefined);
  assert.equal(preparation.stagedMaterials.has(mesh), false);
});

test('successful async preparation still publishes and increments the success counter', async () => {
  const { preparation, mesh } = preparationFixture();
  const completed = PerfCounters.get('streamedDrawsPrepared');
  preparation.waitForPipelines([mesh], [Promise.resolve()]);
  await Promise.all([...preparation.activePipelines]);
  await Promise.resolve();
  preparation.publishCompiled();
  assert.equal(preparation.isMaterialPrepared(mesh, mesh.material), true);
  assert.equal(preparation.pending.has(mesh), false);
  assert.equal(PerfCounters.get('streamedDrawsPrepared'), completed + 1);
});

test('rejected async preparation is recorded and never classified as prepared', async () => {
  const { preparation, mesh } = preparationFixture();
  const rejected = PerfCounters.get('streamedDrawAsyncPipelineRejections');
  preparation.waitForPipelines([mesh], [Promise.reject(new Error('test pipeline rejection'))]);
  await Promise.all([...preparation.activePipelines]);
  await Promise.resolve();
  preparation.publishCompiled();
  assert.equal(preparation.isMaterialPrepared(mesh, mesh.material), false);
  assert.equal(preparation.isMaterialReady(mesh, mesh.material), true);
  assert.equal(preparation.pending.has(mesh), false);
  assert.equal(PerfCounters.get('streamedDrawAsyncPipelineRejections'), rejected + 1);
});

test('speculative warmup bounds non-lease registrations and stale scans per frame', () => {
  const registered = [];
  let checked = 0;
  const preparation = { settings: { enabled: true },
    isMaterialReady: () => { checked++; return false; },
    acquireInitialInstanceHandoff: () => null,
    register: mesh => registered.push(mesh),
  };
  const warmup = new DeferredDrawWarmup({ scene: {}, preparation, maxLeases: 2, now: () => 0 });
  for (let i = 0; i < 10; i++) warmup.queue.push({ parent: {}, material: {},
    userData: { deferInitialPreparation: true } });
  warmup.queue[0].parent = null;
  warmup.update();
  assert.equal(registered.length, 1);
  assert.equal(checked, 1);
  assert.equal(warmup.queueHead, 2);
  assert.equal(warmup.queue[0], null);
  assert.equal(warmup.queue[1], null);
  warmup.update({ paused: true });
  assert.equal(warmup.queueHead, 2);
  for (let i = 0; i < 4; i++) warmup.update();
  assert.equal(registered.length, 9);
  assert.equal(warmup.queue.length, 0);
  assert.equal(warmup.queueHead, 0);
  warmup.dispose();
});

test('cancelled pipeline jobs retain their material lease until outstanding work settles', async () => {
  const { preparation, mesh } = preparationFixture();
  let resolve;
  const pipeline = new Promise(done => { resolve = done; });
  preparation.waitForPipelines([mesh], [pipeline]);
  const material = mesh.material;
  const job = preparation.compiling.get(mesh);
  // Model cancel's removal of publication state without a renderer fixture.
  preparation.pending.delete(mesh);
  preparation.compiling.delete(mesh);
  job.materials.delete(mesh);
  preparation.compileJobs.delete(job);
  assert.equal(preparation.compilingMaterials.get(material), 1);
  resolve();
  await Promise.all([...preparation.activePipelines]);
  await Promise.resolve();
  assert.equal(preparation.compilingMaterials.has(material), false);
});

test('overlapping pipeline jobs retain shared material until every referencing job settles', async () => {
  const { preparation, mesh } = preparationFixture();
  const second = { material: mesh.material };
  let releaseFirst, releaseSecond;
  preparation.waitForPipelines([mesh], [new Promise(resolve => { releaseFirst = resolve; })]);
  preparation.waitForPipelines([second], [new Promise(resolve => { releaseSecond = resolve; })]);
  assert.equal(preparation.compilingMaterials.get(mesh.material), 2);
  releaseFirst();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(preparation.compilingMaterials.get(mesh.material), 1);
  releaseSecond();
  await Promise.all([...preparation.activePipelines]);
  await Promise.resolve();
  assert.equal(preparation.compilingMaterials.has(mesh.material), false);
});

test('a later draw waiting on a rejected shared pipeline is not certified as prepared', async () => {
  const { preparation, mesh } = preparationFixture();
  let reject;
  preparation.waitForPipelines([mesh], [new Promise((_resolve, fail) => { reject = fail; })]);
  const dependent = { material: {} };
  preparation.waitForPipelines([dependent], []);
  reject(new Error('shared pipeline rejected'));
  await Promise.all([...preparation.activePipelines]);
  await Promise.resolve();
  preparation.publishCompiled();
  assert.equal(preparation.isMaterialPrepared(mesh, mesh.material), false);
  assert.equal(preparation.isMaterialPrepared(dependent, dependent.material), false);
  assert.equal(preparation.isMaterialReady(dependent, dependent.material), true);
  assert.equal(preparation.compilingMaterials.size, 0);
});
