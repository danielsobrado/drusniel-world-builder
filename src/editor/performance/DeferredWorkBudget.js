import { FrameSlack } from './FrameSlack.js';
import { SlicedInstanceUploads } from '../stylized/lod/SlicedInstanceUploads.js';
import { PerfCounters } from './qa/PerfCounters.js';
import { PreparationPressure, hasPreparationBacklog } from './PreparationPressure.js';
import { setIteratorLoading } from '../stylized/ResumableIterator.js';
import { StreamingBackpressure, countPreparedBacklog } from './StreamingBackpressure.js';

const UPLOAD_COUNTERS = [
  'textureBytesUploaded', 'attributeBytesUploaded', 'publicationCustomAttributeBytes', 'terrainMaterialBakeGpuUploadBytes',
  'streamedDrawInitialUploadBytes', 'localGroundUploadBytes',
];

// A settling QA warmup measures nothing, so preparation may fill a 25 FPS frame.
const WARMUP_TARGET_MS = 40;
const WARMUP_MAXIMUM_MS = 25;

/** One shared allowance; collision/physics remain mandatory work. */
export class DeferredWorkBudget {
  constructor(settings) {
    this.settings = settings;
    this.warmup = false;
    // Queues pass their own gameplay cap, which would hold a warmup to 3 ms a turn.
    this.provider = max => this.available(this.warmup ? this.maximumMs : max);
    this.runner = work => this.run(work);
    this.maximumMs = settings.maximumMs ?? 1.2;
    this.maxUploadBytes = settings.maxUploadBytes ?? 2 * 1024 * 1024;
    this.uploadBaseline = 0;
    this.uploadReserved = 0;
    this.pressure = new PreparationPressure({ minimumMs: settings.minimumMs, maximumMs: this.maximumMs });
    this.backpressure = new StreamingBackpressure({
      highWatermark: settings.preparedHighWatermark ?? 32,
      lowWatermark: settings.preparedLowWatermark ?? 16,
    });
    this.workerClient = null;
    this.shouldYield = () => this.peek(Number.POSITIVE_INFINITY) <= 0;
    this.boundQueues = new WeakSet();
    this.slack = new FrameSlack({ targetMs: 1000 / settings.targetFps,
      reserveMs: settings.reserveMs, maximumMs: this.maximumMs });
  }
  get backpressureActive() {
    return this.settings.enabled && !this.warmup && this.backpressure.active;
  }

  /** Raise the allowance while a QA warmup settles; gameplay never calls this with true. */
  setWarmup(active) {
    if (active === this.warmup) return;
    this.warmup = active;
    setIteratorLoading(active);
    this.maximumMs = active ? WARMUP_MAXIMUM_MS : this.settings.maximumMs ?? 1.2;
    const baseUploadBytes = this.settings.maxUploadBytes ?? 2 * 1024 * 1024;
    this.maxUploadBytes = active ? Math.max(8 * 1024 * 1024, baseUploadBytes) : baseUploadBytes;
    this.slack.maximumMs = this.maximumMs;
    this.pressure.maximumMs = this.maximumMs;
    // Draw preparation needs strict slack, which a 144 Hz target rarely leaves.
    this.slack.targetMs = active ? WARMUP_TARGET_MS : 1000 / this.settings.targetFps;
    if (active) {
      this.workerClient?.pump?.();
    }
  }
  beginFrame() {
    this.pressure.update(this.slack.now(), hasPreparationBacklog(this.preparationSurface));
    const backlog = countPreparedBacklog(this.preparationSurface);
    const gate = this.backpressure.update(backlog);
    if (gate.released) {
      this.workerClient?.pump?.();
    }
    this.slack.beginFrame();
    this.uploadBaseline = this.uploadBytes();
    this.uploadReserved = 0;
  }

  resetTimingHistory() {
    this.slack.reset();
    this.pressure.reset();
    this.uploadBaseline = this.uploadBytes();
    this.uploadReserved = 0;
  }

  attachWorkerClient(workerClient) {
    this.workerClient = workerClient ?? null;
    if (workerClient && typeof workerClient.setBackpressureGate === 'function') {
      workerClient.setBackpressureGate((job) => this.settings.enabled
        && !this.warmup
        && this.backpressure.shouldDefer(job?.priority));
    }
  }
  uploadBytes() {
    let total = 0;
    for (const counter of UPLOAD_COUNTERS) total += PerfCounters.get(counter);
    return total;
  }
  publishedBytes() { return Math.max(0, this.uploadBytes() - this.uploadBaseline); }
  remainingUploadBytes() {
    return this.settings.enabled
      ? Math.max(0, this.maxUploadBytes - this.publishedBytes() - this.uploadReserved)
      : Number.POSITIVE_INFINITY;
  }
  canPublish(bytes) {
    if (!this.settings.enabled || bytes <= 0) return true;
    return bytes <= this.remainingUploadBytes()
      || (this.publishedBytes() === 0 && this.uploadReserved === 0 && bytes > this.maxUploadBytes);
  }
  reserveUpload(bytes) {
    const frame = this.slack.frameId;
    const amount = this.settings.enabled ? Math.min(bytes, this.remainingUploadBytes()) : 0;
    this.uploadReserved += amount;
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      if (frame === this.slack.frameId) this.uploadReserved -= amount;
    };
  }
  available(maxMs) {
    return this.settings.enabled
      ? this.slack.available(Math.min(this.pressure.floorMs, maxMs), maxMs)
      : maxMs;
  }
  run(work) { return this.slack.defer(work); }
  tryRun(work, maxMs = Number.POSITIVE_INFINITY) {
    if (!(this.available(maxMs) > 0)) return undefined;
    return this.run(work);
  }
  reserve(maxMs) {
    if (this.settings.enabled) return this.slack.reserve(Math.min(this.pressure.floorMs, maxMs), maxMs);
    return this.unbudgetedReservation();
  }
  reserveStrict(maxMs) {
    if (this.settings.enabled) return this.slack.reserveStrict(maxMs);
    return this.unbudgetedReservation();
  }
  unbudgetedReservation() {
    let active = true;
    return { cancel: () => { active = false; }, run: work => {
      if (!active) return;
      active = false;
      return this.run(() => work(() => false));
    } };
  }
  peek(maxMs) {
    return this.settings.enabled
      ? this.slack.peek(Math.min(this.pressure.floorMs, maxMs), maxMs) : maxMs;
  }
  endFrame() {
    PerfCounters.set('framePublicationUploadBytes', Math.max(0, this.uploadBytes() - this.uploadBaseline));
    PerfCounters.set('framePreparationBacklogAgeMs', this.pressure.ageMs);
    PerfCounters.set('frameDeferredPressureFloorMs', this.pressure.floorMs);
    PerfCounters.set('streamingPreparedBacklog', this.backpressure.lastBacklog);
    PerfCounters.set('streamingBackpressureActive', this.backpressureActive ? 1 : 0);
    PerfCounters.set('frameFixedCpuMs', this.slack.endFrame());
    PerfCounters.set('frameDeferredCpuMs', this.slack.deferredMs);
    PerfCounters.set('frameMaxDeferredUnitMs', this.slack.maxDeferredUnitMs);
    if (this.settings.enabled && this.slack.maxDeferredUnitMs > this.maximumMs) {
      PerfCounters.inc('frameDeferredUnitOverruns');
      PerfCounters.inc('frameDeferredUnitOverrunMs', this.slack.maxDeferredUnitMs - this.maximumMs);
    }
    PerfCounters.set('framePeakFixedCpuMs', this.slack.peakFixedMs ?? 0);
    PerfCounters.set('frameDeferredBudgetMs', this.settings.enabled
      ? this.slack.strictAvailable(6)
      : 6);
  }
  bindQueue(queue, shouldYield) {
    if (!queue || this.boundQueues.has(queue)) return;
    this.boundQueues.add(queue);
    const previousGate = queue.shouldYield;
    queue.budgetProvider = this.provider;
    queue.workRunner = this.runner;
    queue.unlimitedBuilds = () => this.warmup;
    // Preserve the legacy gate only when adaptive scheduling is disabled.
    queue.shouldYield = () => this.settings.enabled
      ? shouldYield()
      : Boolean(previousGate?.call(queue));
  }

  dispose() {
    this.slicedInstanceUploads?.dispose();
    this.slicedInstanceUploads = null;
  }

  attachSurface(surface) {
    if (!surface) return;
    this.preparationSurface = surface;
    const shouldYield = this.shouldYield;
    const queues = ['grassBuildQueue', 'flowerBuildQueue', 'treeBuildQueue', 'rockBuildQueue',
      'bushBuildQueue', 'detailBuildQueue', 'aquaticBuildQueue', 'tropicalBuildQueue'];
    for (const name of queues) this.bindQueue(surface[name], shouldYield);

    surface.isLoading = () => this.warmup;
    surface.workBudgetProvider = this.provider;
    surface.runDeferredWork = this.runner;
    surface.reserveDeferredWork = max => this.reserve(max);
    surface.reserveStrictDeferredWork = max => this.reserveStrict(max);
    surface.shouldYieldWork = shouldYield;
    surface.hasPublicationPressure = () => this.remainingUploadBytes() < this.maxUploadBytes / 2;
    surface.publicationBudget = this;
    const enhancements = surface.config?.enhancements;
    const renderer = surface.terrainView?.renderer;
    const slicing = enhancements?.slicedInstancePublication && renderer?.backend?.isWebGPUBackend;
    if (this.slicedInstanceUploads && (!slicing || this.slicedInstanceUploads.renderer !== renderer)) {
      this.slicedInstanceUploads.dispose();
      this.slicedInstanceUploads = null;
    }
    if (slicing) this.slicedInstanceUploads ??= new SlicedInstanceUploads(renderer, enhancements.instanceSliceBudget);
    if (surface.meadowGrass) {
      surface.meadowGrass.workRunner = this.runner;
      for (const layer of [surface.meadowGrass.blades, surface.meadowGrass.cards]) {
        if (layer?.batchBudget) layer.batchBudget.shared = this;
      }
    }
    if (surface.rockView) surface.rockView.shouldYieldWork = shouldYield;
    this.bindQueue(surface.rockView?.manifestStore?.queue, shouldYield);
    this.bindQueue(surface.treeView?.manifestStore?.queue, shouldYield);
  }
}
