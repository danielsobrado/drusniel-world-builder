import { ComputeTimestampCapture } from './ComputeTimestampCapture.js';

function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const at = fraction => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? null;
  return { samples: sorted.length, avgMs: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null,
    p50Ms: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99), p999Ms: at(0.999), maxMs: sorted.at(-1) ?? null };
}

/**
 * Optional sampled GPU pass queries. Readback never blocks the animation frame.
 *
 * `burstFrames` times that many consecutive frames per readback. A readback takes most of a
 * second under load, so one frame each leaves about 20 samples in a 20 s run, too few for a p95.
 */
export class GpuPassProfiler {
  constructor(renderer, { requested = false, sampleEvery = 8, retainHistory = true, staggerSamples = false, computeTimings = false, burstFrames = 1 } = {}) {
    this.renderer = renderer;
    this.backend = renderer?.backend;
    this.requested = requested;
    this.computeRequested = computeTimings;
    this.computeSamples = [];
    this.latestComputeSample = null;
    this.device = this.backend?.device;
    this.enabled = requested && this.backend?.isWebGPUBackend === true && this.backend.trackTimestamp === true;
    this.sampleEvery = sampleEvery;
    this.staggerSamples = staggerSamples;
    // Compute capture holds one frame at a time.
    this.burstFrames = computeTimings ? 1 : burstFrames;
    this.burst = [];
    this.retainHistory = retainHistory;
    this.latestSample = null;
    this.scope = null;
    this.frame = 0;
    this.samples = [];
    this.labels = new Map();
    this.gameplayLabels = new Map();
    this.gameplayOpen = false;
    this.gameplayScope = null;
    this.pending = null;
    this.error = null;
    if (!this.enabled) return;
    this.backend.trackTimestamp = false;
    this.originalBeginRender = this.backend.beginRender;
    this.wrappedBeginRender = context => {
      const result = this.originalBeginRender.call(this.backend, context);
      if (this.active) {
        const uid = this.backend.getTimestampUID(context);
        const target = context.renderTarget;
        const textureName = target?.texture?.name;
        const name = textureName === 'ShadowMapFarCascade' ? textureName : context.color === false ? 'shadow/depth'
          : textureName || target?.name || (target ? 'offscreen' : 'screen');
        const label = `${name} (context ${context.id})`;
        this.labels.set(uid, label);
        if (this.gameplayOpen) this.gameplayLabels.set(uid, label);
      }
      return result;
    };
    this.backend.beginRender = this.wrappedBeginRender;
    this.computeCapture = computeTimings && ComputeTimestampCapture.supported(this.backend)
      ? new ComputeTimestampCapture(this.backend, () => this.active === true) : null;
  }
  reset() { this.burst.length = 0; this.samples.length = 0; this.latestSample = null; this.computeSamples.length = 0; this.latestComputeSample = null; this.scope = null; this.frame = 0; this.generation = (this.generation ?? 0) + 1; }
  beginFrame(timestamp) {
    if (!this.enabled || this.pending || this.error) return;
    if (this.renderer.backend !== this.backend || this.backend.device !== this.device || this.renderer._isDeviceLost) {
      this.error = 'GPU timestamp renderer or device changed.';
      this.latestSample = this.latestComputeSample = null;
      return;
    }
    const frame = this.frame++;
    const phase = frame % (this.staggerSamples ? this.sampleEvery * 2 + 1 : this.sampleEvery);
    if (!this.burst.length && phase !== 0 && !(this.staggerSamples && phase === this.sampleEvery)) return;
    this.active = true;
    this.scope = null;
    this.mixedScope = false;
    this.timestamp = timestamp;
    this.sampleFrame = frame;
    this.computeCapture?.reset();
    this.labels.clear();
    this.gameplayLabels.clear();
    this.gameplayOpen = false;
    this.gameplayScope = null;
    this.backend.trackTimestamp = true;
  }
  markScope(scope) {
    if (!this.active || this.mixedScope) return;
    if (this.scope && this.scope !== scope) { this.mixedScope = true; this.scope = null; }
    else this.scope = scope;
  }
  beginGameplay(scope) {
    if (!this.active || scope === null) return;
    this.gameplayLabels.clear();
    this.gameplayScope = scope;
    this.gameplayOpen = true;
  }

  endGameplay(completed = true) {
    this.gameplayOpen = false;
    if (!completed) { this.gameplayScope = null; this.gameplayLabels.clear(); }
  }

  endFrame() {
    if (!this.active) return;
    this.active = false;
    this.backend.trackTimestamp = false;
    this.burst.push({ labels: new Map(this.labels), gameplayLabels: new Map(this.gameplayLabels),
      gameplayScope: this.gameplayOpen ? null : this.gameplayScope, timestamp: this.timestamp, scope: this.scope });
    this.gameplayOpen = false;
    if (this.burst.length < this.burstFrames) return;
    const burst = this.burst.splice(0);
    const timestamp = this.timestamp;
    const generation = this.generation;
    const scope = this.scope;
    const sampleFrame = this.sampleFrame;
    const compute = this.computeCapture?.snapshot();
    // Resolving requires tracking enabled at call time, before the first await.
    this.backend.trackTimestamp = true;
    let readback;
    try { readback = this.renderer.resolveTimestampsAsync('render'); }
    catch (error) { this.error = String(error?.message ?? error); return; }
    finally { this.backend.trackTimestamp = false; }
    this.pending = Promise.resolve(readback).then(() => {
      if (generation !== this.generation || !this.enabled || this.renderer.backend !== this.backend
          || this.backend.device !== this.device || this.renderer._isDeviceLost) return;
      for (const recorded of burst) this.collectSample(recorded);
    }).then(async () => {
      if (!compute || !this.enabled || this.renderer.backend !== this.backend
          || this.backend.device !== this.device || this.renderer._isDeviceLost) return;
      if (compute.expected > 0) {
        this.backend.trackTimestamp = true;
        let computeReadback;
        try { computeReadback = this.renderer.resolveTimestampsAsync('compute'); }
        finally { this.backend.trackTimestamp = false; }
        await computeReadback;
      }
      if (generation !== this.generation || !this.enabled || this.renderer.backend !== this.backend
          || this.backend.device !== this.device || this.renderer._isDeviceLost) return;
      const sample = { timestamp, scope, frame: sampleFrame, generation: generation ?? 0,
        ...this.computeCapture.read(compute) };
      this.latestComputeSample = sample;
      if (this.retainHistory && this.computeSamples.length < 2000) this.computeSamples.push(sample);
      else if (!this.retainHistory) this.computeSamples[0] = sample;
    }).catch(error => {
      this.error = String(error?.message ?? error);
      this.latestSample = this.latestComputeSample = null;
    }).finally(() => { this.pending = null; });
  }
  /** Turns one recorded frame's resolved queries into a sample. */
  collectSample({ labels, gameplayLabels, gameplayScope, timestamp, scope }) {
    const passes = {}, gameplayPasses = {};
    let completeGameplay = Boolean(gameplayScope && gameplayLabels.size);
    for (const [uid, name] of labels) {
      const available = this.backend.hasTimestampQuery?.(uid) !== false;
      const value = available ? this.backend.getTimestamp(uid) : undefined;
      const valid = Number.isFinite(value) && value >= 0;
      if (valid) passes[name] = (passes[name] ?? 0) + value;
      if (gameplayLabels.has(uid)) {
        if (valid) gameplayPasses[name] = (gameplayPasses[name] ?? 0) + value;
        else completeGameplay = false;
      }
    }
    if (!Object.keys(passes).length) return;
    const sample = { timestamp, scope, totalMs: Object.values(passes).reduce((a, b) => a + b, 0), passes };
    if (completeGameplay) sample.gameplay = { scope: gameplayScope, passes: gameplayPasses,
      totalMs: Object.values(gameplayPasses).reduce((a, b) => a + b, 0) };
    this.latestSample = sample;
    if (this.retainHistory && this.samples.length < 2000) this.samples.push(sample);
    else if (!this.retainHistory) this.samples[0] = sample;
  }

  report() {
    if (!this.requested) return null;
    const passes = {};
    for (const sample of this.samples) for (const [name, value] of Object.entries(sample.passes)) {
      (passes[name] ??= []).push(value);
    }
    const computePasses = {}, computeWorkloads = {};
    for (const sample of this.computeSamples.filter(sample => sample.complete)) {
      for (const [name, value] of Object.entries(sample.passes)) (computePasses[name] ??= []).push(value);
      for (const [name, workload] of Object.entries(sample.workloads ?? {})) {
        const values = computeWorkloads[name] ??= { gpu: [], cpu: [] };
        if (Number.isFinite(workload.gpuMs)) values.gpu.push(workload.gpuMs);
        if (Number.isFinite(workload.cpuMs)) values.cpu.push(workload.cpuMs);
      }
    }
    return { supported: this.enabled, error: this.error,
      source: 'WebGPU timestamp queries', sampleEvery: this.sampleEvery, burstFrames: this.burstFrames,
      total: stats(this.samples.map(sample => sample.totalMs)),
      passes: Object.fromEntries(Object.entries(passes).map(([name, values]) => [name, stats(values)])),
      frames: this.samples.slice(),
      ...(this.computeRequested ? { compute: {
        supported: Boolean(this.computeCapture),
        total: stats(this.computeSamples.filter(sample => sample.complete).map(sample => sample.totalMs)),
        passes: Object.fromEntries(Object.entries(computePasses).map(([name, values]) => [name, stats(values)])),
        workloads: Object.fromEntries(Object.entries(computeWorkloads).map(([name, value]) => [name, {
          gpu: stats(value.gpu), cpuSubmission: stats(value.cpu),
        }])),
        frames: this.computeSamples.slice(),
        scope: 'Submitted Renderer.compute group durations; CPU submission measures backend begin-to-finish only. Known direct compute submissions are counted but untimed; not whole-GPU coverage.',
      } } : {}),
      scope: 'Sampled render passes; excludes CPU submission, uploads and compute work.' };
  }
  dispose() {
    if (!this.enabled) return;
    this.active = false;
    this.latestSample = null;
    this.latestComputeSample = null;
    this.computeCapture?.dispose();
    this.backend.trackTimestamp = false;
    if (this.backend.beginRender === this.wrappedBeginRender) this.backend.beginRender = this.originalBeginRender;
    this.enabled = false;
  }
}
