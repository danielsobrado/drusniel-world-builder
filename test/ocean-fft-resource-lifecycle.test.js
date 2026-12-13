import assert from 'node:assert/strict';
import test from 'node:test';

import { OCEAN_FFT_FIELD } from '../src/editor/water/fft/OceanFftGpuKernels.js';
import { buildCascadeSpectra } from '../src/editor/water/fft/OceanFftGpuLayout.js';
import { OCEAN_FFT_STATE as S, OceanFftRuntime } from '../src/editor/water/fft/OceanFftRuntime.js';
import { fakeGpu, fakeRenderer, WINDY } from './helpers/oceanFftFixtures.js';
import { OceanFftController } from '../src/editor/water/fft/OceanFftController.js';

// PR I phase I.2 runtime lifecycle with a fake renderer and fake GPU objects:
// states, zero work when off or unchanged, publish-only-complete, failure and disposal.
// The real GPU path is exercised by scripts/run-ocean-fft-qa.mjs.

const CONFIG = Object.freeze({ size: 8, tileSizes: [48] });
const spectra = (seed = 1) => buildCascadeSpectra({ size: 8, seed, params: WINDY, cascades: [{ tileSizeMeters: 48, kMin: 0, kMax: Infinity }] });
const silent = { error() {} };

async function activeRuntime(options = {}) {
  const fake = fakeRenderer(options);
  const gpu = fakeGpu();
  const runtime = new OceanFftRuntime(fake.renderer, { gpu, log: silent });
  assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
  return { ...fake, gpu, runtime };
}

test('off and unsupported runtimes issue no GPU work and publish nothing', () => {
  const off = fakeRenderer();
  const disabled = new OceanFftRuntime(off.renderer, { enabled: false, gpu: fakeGpu(), log: silent });
  assert.equal(disabled.state, S.DISABLED);
  assert.equal(disabled.configure({ ...CONFIG, spectra: spectra() }), false);
  assert.equal(disabled.prepare(1), false);
  assert.equal(off.renderer.computes + off.renderer.renders, 0);

  const webgl = fakeRenderer({ webgpu: false });
  const fallback = new OceanFftRuntime(webgl.renderer, { gpu: fakeGpu(), log: silent });
  assert.equal(fallback.state, S.UNSUPPORTED);
  assert.match(fallback.reason, /WebGPU/);
  assert.equal(fallback.configure({ ...CONFIG, spectra: spectra() }), false);
  assert.equal(fallback.prepare(1), false);
  assert.equal(fallback.output, null);
});

test('one runtime per renderer until it is disposed', () => {
  const { renderer } = fakeRenderer();
  const first = new OceanFftRuntime(renderer, { gpu: fakeGpu(), log: silent });
  assert.throws(() => new OceanFftRuntime(renderer, { gpu: fakeGpu(), log: silent }), /already owns/);
  first.dispose();
  assert.doesNotThrow(() => new OceanFftRuntime(renderer, { gpu: fakeGpu(), log: silent }).dispose());
});

test('first dispatch publishes only after a clean validation scope, then every transform publishes', async () => {
  const { runtime, renderer } = await activeRuntime();
  assert.equal(runtime.state, S.READY);
  assert.equal(runtime.prepare(10), true);
  assert.equal(runtime.output, null, 'nothing is published while the first dispatch is validated');
  assert.equal(runtime.prepare(11), false, 'no work is queued behind the warm-up');
  assert.equal(await runtime.settled(), S.ACTIVE);
  assert.equal(runtime.output.timeSeconds, 10);
  assert.equal(runtime.prepare(12), true);
  assert.equal(runtime.output.timeSeconds, 12);
  assert.equal(renderer.computes, 2);
  assert.equal(renderer.renders, 2);
  assert.equal(renderer.target, null, 'the previous render target is restored');
});

test('unchanged time, spectrum and field skip; seeks, new spectra and field changes dispatch', async () => {
  const { runtime, renderer } = await activeRuntime();
  runtime.prepare(5);
  await runtime.settled();
  assert.equal(runtime.prepare(5), false);
  assert.equal(runtime.prepare(5 + 512), false, 'one repeat period later is the same tick');
  assert.equal(runtime.prepare(4), true, 'seek backward');
  runtime.setSpectrum(spectra(2));
  assert.equal(runtime.prepare(4), true, 'new spectrum revision');
  runtime.setField(OCEAN_FFT_FIELD.HEIGHT);
  assert.equal(runtime.prepare(4), true, 'field change');
  assert.equal(renderer.computes, 4);
  assert.equal(runtime.counters.skipped, 2);
  assert.throws(() => runtime.setField(7), RangeError);
});

test('an invalid spectrum throws and leaves the previous one live', async () => {
  const { runtime } = await activeRuntime();
  runtime.prepare(1);
  await runtime.settled();
  const revision = runtime.spectrumRevision;
  const broken = spectra(3);
  broken[0].h0[4] = Number.NaN;
  assert.throws(() => runtime.setSpectrum(broken), /not finite/);
  assert.equal(runtime.spectrumRevision, revision);
  assert.equal(runtime.state, S.ACTIVE);
  assert.ok(runtime.output);
});

test('a validation error on the first dispatch fails the runtime and releases its GPU objects', async () => {
  const { runtime, gpu } = await activeRuntime({ scopeError: { message: 'bad shader' } });
  runtime.prepare(1);
  assert.equal(await runtime.settled(), S.FAILED);
  assert.match(runtime.reason, /bad shader/);
  assert.equal(runtime.output, null);
  assert.equal(gpu.live.size, 0);
  assert.equal(runtime.prepare(2), false);
});

test('device loss and a replaced device fail safely; reconfigure recovers', async () => {
  const lost = await activeRuntime();
  lost.runtime.prepare(1);
  await lost.runtime.settled();
  lost.loseDevice({ reason: 'destroyed', message: 'gone' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lost.runtime.state, S.FAILED);
  assert.equal(lost.runtime.output, null);
  assert.equal(lost.gpu.live.size, 0);

  const swapped = await activeRuntime();
  swapped.runtime.prepare(1);
  await swapped.runtime.settled();
  swapped.renderer.backend.device = { ...swapped.device };
  assert.equal(swapped.runtime.prepare(2), false);
  assert.equal(swapped.runtime.state, S.FAILED);
  assert.match(swapped.runtime.reason, /device changed/);
  assert.equal(swapped.runtime.configure({ ...CONFIG, spectra: spectra() }), true);
  swapped.runtime.prepare(3);
  assert.equal(await swapped.runtime.settled(), S.ACTIVE);
});

test('reconfigure and dispose release every allocation; a late warm-up cannot publish', async () => {
  const { runtime, gpu } = await activeRuntime();
  runtime.prepare(1);
  const pending = runtime.warming;
  assert.equal(runtime.configure({ size: 16, tileSizes: [48, 12], spectra: [
    ...buildCascadeSpectra({ size: 16, seed: 1, params: WINDY, cascades: [{ tileSizeMeters: 48, kMin: 0, kMax: Infinity }, { tileSizeMeters: 12, kMin: 0, kMax: Infinity }] }),
  ] }), true);
  await pending;
  assert.equal(runtime.state, S.READY, 'the old configuration\'s warm-up is ignored');
  assert.equal(gpu.live.size, 2, 'only the new resources and kernels are live');
  for (let i = 0; i < 20; i++) runtime.configure({ ...CONFIG, spectra: spectra(i) });
  assert.equal(gpu.live.size, 2);
  runtime.dispose();
  assert.equal(gpu.live.size, 0);
  assert.equal(runtime.state, S.DISPOSED);
  assert.equal(runtime.prepare(1), false);
  assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), false);
});

test('suspension releases active FFT resources and reconfiguration regenerates at absolute time', async () => {
  const { runtime, gpu } = await activeRuntime();
  runtime.prepare(10);
  assert.equal(runtime.suspend(), false, 'validation must settle first');
  await runtime.settled();
  assert.equal(runtime.suspend(), true);
  assert.equal(runtime.state, S.SUSPENDED);
  assert.equal(runtime.output, null);
  assert.equal(gpu.live.size, 0);
  assert.equal(runtime.prepare(20), false);
  assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
  runtime.prepare(20);
  assert.equal(await runtime.settled(), S.ACTIVE);
  assert.equal(runtime.output.timeSeconds, 20);
  runtime.dispose();
  assert.equal(gpu.live.size, 0);
});

test('optional geometry fields share one runtime and are charged, published and reclaimed together', async () => {
  const { renderer } = fakeRenderer();
  const gpu = fakeGpu();
  const runtime = new OceanFftRuntime(renderer, { gpu, log: silent, geometrySpacingMeters: 0.75, geometryGradient: true });
  try {
    assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
    assert.equal(runtime.dispatchUnits, 15);
    runtime.prepare(1);
    assert.equal(runtime.output, null);
    await runtime.settled();
    assert.equal(runtime.output.geometry.spacingMeters, 0.75);
    assert.equal(runtime.output.geometry.geometryHeight, runtime.resources.geometryFields.geometryHeight.texture);
    assert.equal(runtime.output.geometry.geometrySlope, runtime.resources.geometryFields.geometrySlope.texture);
    assert.equal(renderer.computes, 3);
    assert.equal(renderer.renders, 3);
    assert.equal(runtime.prepare(1), false);
    runtime.setField(OCEAN_FFT_FIELD.HEIGHT);
    assert.equal(runtime.dispatchUnits, 5);
    runtime.prepare(1);
    assert.equal(runtime.output.geometry, null);
    runtime.setField(OCEAN_FFT_FIELD.SLOPE);
    runtime.prepare(1);
    assert.ok(runtime.output.geometry);
    assert.equal(runtime.suspend(), true);
    assert.equal(runtime.output, null);
    assert.equal(gpu.live.size, 0);
    assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
    runtime.prepare(2);
    await runtime.settled();
    assert.equal(runtime.output.geometry.spacingMeters, 0.75);
  } finally { runtime.dispose(); }
  assert.equal(gpu.live.size, 0);
});

test('invalid optional geometry spacing is rejected without taking renderer ownership', () => {
  const { renderer } = fakeRenderer();
  for (const spacing of [0, -1, NaN, Infinity, '1']) {
    assert.throws(() => new OceanFftRuntime(renderer, { geometrySpacingMeters: spacing }), RangeError);
  }
  new OceanFftRuntime(renderer, { gpu: fakeGpu() }).dispose();
});

test('contact snapshot stays on the validated dispatch revision even when spectrum changes while warming', async () => {
  const { renderer } = fakeRenderer();
  const runtime = new OceanFftRuntime(renderer, { gpu: fakeGpu(), log: silent, geometrySpacingMeters: 1 });
  try {
    assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
    runtime.prepare(1);
    const original = runtime.geometryUpload;
    const revision = runtime.spectrumRevision;
    runtime.setSpectrum(spectra(2));
    assert.equal(runtime.geometrySnapshot, null);
    await runtime.settled();
    assert.equal(runtime.geometrySnapshot.upload, original);
    assert.equal(runtime.geometrySnapshot.spectrumRevision, revision);
    runtime.prepare(2);
    assert.equal(runtime.geometrySnapshot.upload, runtime.geometryUpload);
    assert.equal(runtime.geometrySnapshot.spectrumRevision, runtime.spectrumRevision);
    runtime.suspend();
    assert.equal(runtime.geometrySnapshot, null);
  } finally { runtime.dispose(); }
});

test('idle geometry stops dispatching after cold warmup and republishes at the same tick on demand', async () => {
  const { renderer } = fakeRenderer();
  const runtime = new OceanFftRuntime(renderer, { gpu: fakeGpu(), log: silent, geometrySpacingMeters: 1 });
  try {
    runtime.configure({ ...CONFIG, spectra: spectra() });
    runtime.setGeometryDemand(false);
    assert.equal(runtime.dispatchUnits, 10);
    runtime.prepare(1);
    await runtime.settled();
    assert.ok(runtime.output.geometry);
    assert.equal(runtime.dispatchUnits, 5);
    assert.equal(runtime.prepare(1), true);
    assert.equal(runtime.output.geometry, null);
    assert.equal(runtime.geometrySnapshot, null);
    assert.equal(runtime.prepare(1), false);
    runtime.setGeometryDemand(true);
    assert.equal(runtime.dispatchUnits, 10);
    assert.equal(runtime.prepare(1), true);
    assert.ok(runtime.output.geometry.geometryHeight);
    assert.equal(runtime.output.geometry.geometrySlope, undefined);
  } finally { runtime.dispose(); }
});

test('device replacement invalidates an unchanged FFT tick before the skip path', async () => {
  const { runtime, renderer, gpu } = await activeRuntime();
  try {
    runtime.prepare(1);
    await runtime.settled();
    renderer.backend.device = {};
    assert.equal(runtime.prepare(1), false);
    assert.equal(runtime.state, S.FAILED);
    assert.equal(runtime.output, null);
    assert.equal(gpu.live.size, 0);
    assert.equal(renderer.computes, 1);
    assert.equal(runtime.counters.skipped, 0);
  } finally { runtime.dispose(); }
});

test('device replacement during warmup cannot publish the old texture', async () => {
  for (const prepareAgain of [false, true]) {
    const { runtime, renderer, gpu } = await activeRuntime();
    try {
      runtime.prepare(1);
      const pending = runtime.warming;
      renderer.backend.device = {};
      if (prepareAgain) assert.equal(runtime.prepare(1), false);
      await pending;
      assert.equal(runtime.state, S.FAILED);
      assert.equal(runtime.output, null);
      assert.equal(runtime.geometrySnapshot, null);
      assert.equal(gpu.live.size, 0);
      assert.equal(renderer.computes, 1);
    } finally { runtime.dispose(); }
  }
});

test('warmup never pops an error scope that it did not push', async () => {
  const { runtime, device } = await activeRuntime();
  try {
    delete device.pushErrorScope;
    let pops = 0;
    device.popErrorScope = async () => { pops++; return { message: 'unrelated error' }; };
    runtime.prepare(1);
    assert.equal(await runtime.settled(), S.ACTIVE);
    assert.equal(pops, 0);
  } finally { runtime.dispose(); }
});

test('optional geometry warmup is scheduled only while cold or suspended', () => {
  const controller = Object.create(OceanFftController.prototype);
  controller.binding = { geometryFields: {} };
  controller.runtime = { state: S.READY, warming: null };
  assert.equal(controller.geometryWarmupNeeded, true);
  controller.runtime.warming = Promise.resolve();
  assert.equal(controller.geometryWarmupNeeded, false);
  controller.runtime.warming = null;
  for (const state of [S.ACTIVE, S.FAILED, S.DISPOSED, S.DISABLED, S.UNSUPPORTED]) {
    controller.runtime.state = state;
    assert.equal(controller.geometryWarmupNeeded, false);
  }
  controller.runtime.state = S.SUSPENDED;
  assert.equal(controller.geometryWarmupNeeded, true);
  controller.binding.geometryFields = null;
  assert.equal(controller.geometryWarmupNeeded, false);
});

test('deferred geometry restoration separates resource allocation from first transform', () => {
  const controller = Object.create(OceanFftController.prototype);
  const calls = [];
  controller.binding = { geometryFields: {} };
  controller.runtime = { state: S.SUSPENDED, renderer: {}, warming: null };
  controller.prepareSurfaceResources = () => { calls.push('allocate'); controller.runtime.state = S.READY; return true; };
  controller.warmSurfaceTransform = time => { calls.push(time); return true; };
  assert.equal(controller.prewarmGeometry(1), false);
  assert.deepEqual(calls, ['allocate']);
  assert.equal(controller.prewarmGeometry(2), true);
  assert.deepEqual(calls, ['allocate', 2]);
});

test('shared spectral evolution runs once before all fields and is charged once', async () => {
  const { renderer } = fakeRenderer();
  const gpu = fakeGpu(), calls = [];
  renderer.compute = node => calls.push(node);
  const runtime = new OceanFftRuntime(renderer, { gpu, log: silent, shareEvolution: true,
    geometrySpacingMeters: 1, geometryGradient: true });
  try {
    assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
    assert.equal(runtime.dispatchUnits, 16);
    const shared = runtime.kernels.sharedEvolution;
    runtime.prepare(1);
    await runtime.settled();
    assert.equal(calls.length, 4);
    assert.equal(calls[0], shared);
    assert.equal(calls.filter(node => node === shared).length, 1);
    assert.equal(runtime.prepare(1), false);
    assert.equal(calls.length, 4);
    runtime.setField(OCEAN_FFT_FIELD.HEIGHT);
    assert.equal(runtime.dispatchUnits, 6);
    runtime.prepare(1);
    assert.equal(calls.length, 6);
    assert.equal(calls[4], shared);
    runtime.setSpectrum(spectra(2));
    runtime.prepare(1);
    assert.equal(calls.length, 8);
    assert.equal(calls[6], shared);
    assert.equal(runtime.suspend(), true);
    assert.equal(gpu.live.size, 0);
    assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
    runtime.prepare(2);
    await runtime.settled();
    assert.notEqual(runtime.kernels.sharedEvolution, shared);
    assert.equal(calls[8], runtime.kernels.sharedEvolution);
  } finally { runtime.dispose(); }
  assert.equal(gpu.live.size, 0);
});

function compileFixture() {
  const { renderer } = fakeRenderer();
  const gpu = fakeGpu();
  const node = { name: 'test-compute' }, pipeline = {}, data = { pipeline: {} };
  const createKernels = gpu.createKernels;
  gpu.createKernels = resources => {
    const kernels = createKernels(resources);
    kernels.transform = [node];
    return kernels;
  };
  renderer._pipelines = new Map([[node, { pipeline }]]);
  renderer.backend.get = () => data;
  let finish;
  let calls = 0;
  renderer.compileComputeAsync = async nodes => {
    assert.deepEqual(nodes, [node]);
    calls++;
    await new Promise(resolve => { finish = resolve; });
  };
  const runtime = new OceanFftRuntime(renderer, { gpu, log: silent });
  assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), true);
  return { runtime, renderer, gpu, data, finish: () => finish(), calls: () => calls };
}

test('compute precompile gates dispatch, deduplicates requests and does not publish', async () => {
  const f = compileFixture(), { runtime, renderer } = f;
  try {
    const pending = runtime.precompileCompute();
    assert.equal(runtime.precompileCompute(), pending);
    await Promise.resolve();
    assert.equal(f.calls(), 1);
    assert.equal(runtime.prepare(1), false);
    assert.equal(runtime.configure({ ...CONFIG, spectra: spectra() }), false);
    assert.equal(runtime.output, null);
    f.finish();
    assert.equal(await pending, true);
    assert.equal(runtime.state, S.READY);
    assert.equal(renderer.computes, 0);
    assert.equal(await runtime.precompileCompute(), true);
    assert.equal(f.calls(), 1);
    assert.equal(runtime.prepare(1), true);
    assert.equal(await runtime.settled(), S.ACTIVE);
  } finally { runtime.dispose(); }
});

test('compute precompile detects backend errors even if Three resolves', async () => {
  const f = compileFixture();
  const pending = f.runtime.precompileCompute();
  await Promise.resolve();
  f.data.error = true;
  f.finish();
  assert.equal(await pending, false);
  assert.equal(f.runtime.state, S.FAILED);
  assert.equal(f.runtime.output, null);
  assert.equal(f.gpu.live.size, 0);
  f.runtime.dispose();
});

test('disposing during compile retains GPU ownership until compilation settles', async () => {
  const f = compileFixture();
  const pending = f.runtime.precompileCompute();
  await Promise.resolve();
  f.runtime.dispose();
  assert.equal(f.runtime.output, null);
  assert.equal(f.gpu.live.size, 2);
  assert.throws(() => new OceanFftRuntime(f.renderer), /already owns/);
  f.finish();
  assert.equal(await pending, false);
  assert.equal(f.gpu.live.size, 0);
  new OceanFftRuntime(f.renderer, { gpu: f.gpu }).dispose();
});

test('device replacement during compile cannot publish or reuse old resources', async () => {
  const f = compileFixture();
  const pending = f.runtime.precompileCompute();
  await Promise.resolve();
  f.renderer.backend.device = {};
  assert.equal(f.runtime.prepare(1), false);
  assert.equal(f.runtime.state, S.FAILED);
  assert.equal(f.gpu.live.size, 2);
  f.finish();
  assert.equal(await pending, false);
  assert.equal(f.gpu.live.size, 0);
  f.runtime.dispose();
});
