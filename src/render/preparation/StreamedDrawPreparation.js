import { frame } from '../../config/FrameArchitecture.js';
import { DrawCostHistory } from './DrawCostHistory.js';
import { withDrawPreparation, withPreparationFrame } from './DrawPreparation.js';
import { collectRenderPipelines } from './AsyncRenderPipelines.js';
import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';
import { BudgetedAttributeInitialization } from './BudgetedAttributeInitialization.js';
import { acquireReflectionShadowRegistry } from '../reflections/ReflectionShadowRegistry.js';
import { DrawUploadEstimate } from './DrawUploadEstimate.js';
import { isDirectInstanceMesh, bindDrawPreparation, bindInitialInstancePreparation, initialComputeDraw, isDormantInitialDraw } from './InitialInstancePreparation.js';
import { StagedGeometryUploads } from './StagedGeometryUploads.js';
import { DrawPreparationPriority, DRAW_PRIORITY } from './DrawPreparationPriority.js';
import { StreamedTextureWarmup } from './StreamedTextureWarmup.js';
import { GpuBatchFence } from './GpuBatchFence.js';
import { StagedGeometryVariants } from './StagedGeometryVariants.js';

const MAX_WAIT_FRAMES = 4;
// Shader compilers share the CPU with gameplay, so only a few draws compile at once.
const MAX_COMPILING_DRAWS = 8;
// Loading ends once the draw queue has stayed empty this long.
const LOADING_IDLE_FRAMES = 120;
/**
 * The most one frame counts toward `loadingMaxSeconds`. Play's caps are per frame, so a load cut short
 * by the clock at a frame a second left a town's 300 draws half an hour of queue.
 */
const LOADING_FRAME_MAX_MS = 50;
export const INITIAL_UPLOAD_BYTES_PER_FRAME = 768 * 1024;

/** New renderers are staged on the same scene/pass cache before publication. */
export class StreamedDrawPreparation {
  constructor({ scene, renderer, settings, render, invalidateHistory, diagnostics = false, initialInstanceBudget = null }) {
    Object.assign(this, { scene, renderer, settings, render, invalidateHistory });
    this.prepared = new WeakSet();
    this.preparedVariants = new WeakMap();
    this.bypassedVariants = new WeakMap();
    this.stagedMaterials = new Map();
    this.geometryVariants = new StagedGeometryVariants();
    this.pending = new Set();
    // Rendered draws whose pipelines are still compiling. They stay pending, so hidden.
    this.compiling = new Map();
    this.compileJobs = new Set();
    this.activePipelines = new Set();
    this.compilingMaterials = new Map();
    this.inFlightPipelineDraws = 0;
    this.firstUsePending = new WeakSet();
    this.handoffRequests = new WeakMap();
    this.isolated = new WeakSet();
    this.enqueuedAt = diagnostics ? new Map() : null;
    this.initialUploadBytes = new Map();
    this.initialUploadAttributes = new Map();
    this.attributeInitialization = new BudgetedAttributeInitialization(renderer);
    this.geometryUploads = new StagedGeometryUploads(renderer, initialInstanceBudget);
    this.initialInstanceBudget = this.geometryUploads.supported ? initialInstanceBudget : null;
    this.releaseDrawPreparationBinding = bindDrawPreparation(renderer, this);
    this.releaseInitialInstanceBinding = this.initialInstanceBudget ? bindInitialInstancePreparation(renderer, this) : null;
    this.priority = new DrawPreparationPriority();
    // Queued draws outside the default VISIBLE_SOON class; dropped on publish or cancel.
    this.critical = new Set();
    this.speculative = new Set();
    this.textureWarmup = new StreamedTextureWarmup(renderer);
    this.loadBatch = new GpuBatchFence(renderer);
    this.hidden = new Map();
    this.disposed = false;
    this.waitFrames = 0;
    this.reservation = null;
    this.releaseUpload = null;
    this.uploadEstimate = new DrawUploadEstimate();
    this.hierarchy = null;
    this.hierarchyLease = null;
    this.preparationCostMs = null;
    this.drawCosts = new DrawCostHistory();
    this.compileLimit = MAX_COMPILING_DRAWS;
    // Boot is a load: nothing is playable until the first scenery is drawn.
    this.beginLoading();
  }
  /** True after boot or a camera cut until the queue drains; the frame loop then admits loading-sized batches. */
  get loading() { return this.loadingSince !== null; }
  beginLoading() {
    this.loadingSince = performance.now();
    this.loadingFrameAt = this.loadingSince;
    this.loadingSpentMs = 0;
    this.loadingIdleFrames = 0;
  }
  /** A caller that knows more is coming (visual QA's settle) keeps the load going over a quiet draw queue. */
  holdLoading() {
    if (this.loadingSince === null) this.beginLoading();
    this.loadingIdleFrames = 0;
  }
  /** The same caller saw everything ready: end now rather than after the idle frames. */
  endLoading() { this.loadingSince = null; }
  updateLoading() {
    if (this.loadingSince === null) return;
    const now = performance.now();
    this.loadingSpentMs += Math.min(LOADING_FRAME_MAX_MS, now - this.loadingFrameAt);
    this.loadingFrameAt = now;
    this.loadingIdleFrames = this.requiredPending ? 0 : this.loadingIdleFrames + 1;
    if (this.loadingIdleFrames >= LOADING_IDLE_FRAMES
      || this.loadingSpentMs > (this.settings.loadingMaxSeconds ?? 60) * 1000) this.loadingSince = null;
  }
  /** Queued draws something waits on; speculative warming never holds readiness or a load. */
  get requiredPending() {
    let speculative = 0;
    for (const mesh of this.speculative) if (this.pending.has(mesh)) speculative++;
    return this.pending.size - speculative;
  }
  priorityOf(mesh) {
    return this.critical.has(mesh) ? DRAW_PRIORITY.CRITICAL
      : this.speculative.has(mesh) ? DRAW_PRIORITY.SPECULATIVE : DRAW_PRIORITY.VISIBLE_SOON;
  }
  /** Requests only raise urgency: a draw something now waits on is never demoted to speculative. */
  setPriority(mesh, priority) {
    if (priority === DRAW_PRIORITY.CRITICAL) { this.critical.add(mesh); this.speculative.delete(mesh); }
    else if (priority === DRAW_PRIORITY.VISIBLE_SOON) this.speculative.delete(mesh);
    else if (!this.pending.has(mesh) && !this.critical.has(mesh)) this.speculative.add(mesh);
  }
  get activeCompilingDraws() {
    return Math.max(this.compiling.size, this.inFlightPipelineDraws);
  }
  get canPrepare() {
    return this.activeCompilingDraws < this.compileLimit && this.pending.size > this.compiling.size;
  }
  nextWaiting() {
    for (const mesh of this.pending) if (!this.compiling.has(mesh)) return mesh;
    return undefined;
  }
  get uploadSliceBytes() { return this.initialInstanceBudget?.sliceBytes ?? INITIAL_UPLOAD_BYTES_PER_FRAME; }

  beginFrame(budget) {
    this.updateLoading();
    // No gameplay competes for the CPU while a warmup or load is boosted.
    this.compileLimit = budget.warmup ? Math.max(MAX_COMPILING_DRAWS, this.admission(budget)) : MAX_COMPILING_DRAWS;
    this.geometryUploads.beginFrame(Boolean(budget.warmup));
    this.publishCompiled();
    this.revealPending();
    this.reservation?.cancel();
    this.reservation = null;
    this.releaseUpload?.();
    this.releaseUpload = null;
    if (this.disposed || !this.settings.enabled || !this.canPrepare) {
      this.waitFrames = 0;
      return;
    }
    // Compilation runs late, after simulation and scene updates. Reserve a
    // turn before earlier queues spend the shared allowance; a perpetually
    // busy scene must not leave these meshes hidden indefinitely.
    if (++this.waitFrames >= MAX_WAIT_FRAMES) {
      this.reservation = budget.reserve(6);
      if (this.reservation) {
        const mesh = this.nextWaiting();
        const attributes = this.initialUploadAttributes.get(mesh);
        const sliced = attributes && this.attributeInitialization.supported;
        const excluded = sliced ? [...attributes] : [];
        const { estimate, staged } = this.geometryVariants.withGeometry(mesh, () => {
          const staging = this.geometryUploads.supported && !this.geometryUploads.fallbacks.has(mesh)
            ? this.geometryUploads.entries(mesh).map(entry => entry.attribute) : [];
          return {
            estimate: this.uploadEstimate.estimate(mesh, new Set(), [...excluded, ...staging]),
            staged: staging.length > 0,
          };
        });
        const initial = this.initialUploadBytes.get(mesh) ?? 0;
        const bytes = sliced || staged ? this.uploadSliceBytes + estimate.bytes : Math.max(initial, estimate.bytes);
        this.releaseUpload = budget.reserveUpload?.(bytes);
      }
    }
  }
  admission(budget) {
    return budget?.warmup ? this.settings.loadingMeshesPerFrame ?? this.settings.meshesPerFrame : this.settings.meshesPerFrame;
  }
  flushBudgeted(camera, budget, { starved = false, shouldYield = null } = {}) {
    const reservation = this.reservation;
    this.reservation = null;
    this.releaseUpload?.();
    this.releaseUpload = null;
    const remainingBytes = budget.remainingUploadBytes?.() ?? Infinity;
    const bytes = budget?.warmup ? remainingBytes : Math.min(this.uploadSliceBytes, remainingBytes);
    if (reservation) reservation.run(reservedYield => this.flush(camera, reservedYield, bytes, budget, true));
    else if (starved) budget.run(() => this.flush(camera, shouldYield ?? budget.shouldYield, bytes, budget, true));
    else budget.tryRun(() => this.flush(camera, shouldYield ?? budget.shouldYield, bytes, budget), budget?.warmup ? (budget.maximumMs ?? 25) : 6);
  }
  register(root, { uploadBytes = 0, uploadAttributes = null, priority = DRAW_PRIORITY.VISIBLE_SOON } = {}) {
    this.discover(root, priority);
    if (uploadBytes > 0 && this.pending.has(root)) this.initialUploadBytes.set(root, uploadBytes);
    if (uploadAttributes && this.pending.has(root)) this.initialUploadAttributes.set(root, uploadAttributes);
  }
  registerInitialInstance(mesh) {
    if (!this.initialInstanceBudget || !this.settings.enabled || this.disposed || !isDirectInstanceMesh(mesh)) return;
    if (mesh.count <= 0) {
      if (this.firstUsePending.has(mesh) && !this.stagedMaterials.has(mesh) && !this.handoffRequests.has(mesh)) {
        this.cancel(mesh);
        mesh.visible = false;
        PerfCounters.inc('initialInstanceDormantCancellations');
      }
      return;
    }
    if (this.isMaterialReady(mesh, mesh.material)) return;
    this.firstUsePending.add(mesh);
    this.setPriority(mesh, DRAW_PRIORITY.VISIBLE_SOON);
    this.enqueue(mesh);
  }

  /** A zero-count replacement may use the isolated preparation pass without entering gameplay. */
  acquireInitialInstanceHandoff(mesh, priority = DRAW_PRIORITY.CRITICAL) {
    if (!this.initialInstanceBudget || !this.settings.enabled || this.disposed
      || !isDormantInitialDraw(mesh) || !mesh.parent
      || this.isMaterialReady(mesh, mesh.material)) return null;
    let request = this.handoffRequests.get(mesh);
    if (!request) {
      request = { users: 0, owned: !this.pending.has(mesh) };
      this.handoffRequests.set(mesh, request);
    }
    request.users++;
    this.setPriority(mesh, priority);
    this.enqueue(mesh);
    let released = false;
    return {
      timeoutMs: this.initialInstanceBudget.handoffTimeoutMs,
      ready: () => {
        if (released || this.disposed || !this.settings.enabled || !mesh.parent
          || this.isMaterialReady(mesh, mesh.material)) return true;
        // A different staged material or external cancellation may have consumed the job.
        if (!this.pending.has(mesh)) {
          request.owned = true;
          this.enqueue(mesh);
        }
        return false;
      },
      release: () => {
        if (released) return;
        released = true;
        if (--request.users !== 0 || this.handoffRequests.get(mesh) !== request) return;
        this.handoffRequests.delete(mesh);
        if (request.owned && isDormantInitialDraw(mesh) && !this.stagedMaterials.has(mesh)
          && this.pending.has(mesh)) this.cancel(mesh);
      },
    };
  }

  enqueue(mesh) {
    if (this.pending.has(mesh)) return;
    this.pending.add(mesh);
    if (this.enqueuedAt) {
      this.enqueuedAt.set(mesh, performance.now());
      PerfCounters.inc('streamedDrawJobsQueued');
    }
  }
  cancelDiagnostics(mesh) {
    if (this.enqueuedAt?.delete(mesh)) PerfCounters.inc('streamedDrawJobsCancelled');
  }
  cancelAllDiagnostics() {
    if (!this.enqueuedAt?.size) return;
    PerfCounters.inc('streamedDrawJobsCancelled', this.enqueuedAt.size);
    this.enqueuedAt.clear();
  }
  discover(root = this.scene, priority = DRAW_PRIORITY.VISIBLE_SOON) {
    if (!this.settings.enabled || this.disposed) return;
    // Called after a variant/actor is installed, never scans the scene per frame.
    root.traverse(object => {
      if (!object.isMesh || this.prepared.has(object) || this.isMaterialReady(object, object.material) || object.userData.skipWarmup) return;
      if (this.initialInstanceBudget && initialComputeDraw(object)?.isDormant()) return;
      if (this.initialInstanceBudget && isDirectInstanceMesh(object)) {
        this.registerInitialInstance(object);
        return;
      }
      this.setPriority(object, priority);
      this.enqueue(object);
    });
  }
  markInitialScene() {
    this.scene.traverse(object => {
      if (!object.isMesh || object.userData.deferInitialPreparation) return;
      if (this.initialInstanceBudget && initialComputeDraw(object)?.isDormant()) return;
      if (this.initialInstanceBudget && isDirectInstanceMesh(object) && this.geometryUploads.needsInitialInstanceUpload(object)) {
        this.registerInitialInstance(object);
        return;
      }
      this.markPrepared(object, object.material);
    });
  }
  markPrepared(mesh, material) {
    if (!material) return;
    this.firstUsePending.delete(mesh);
    this.prepared.add(mesh);
    let variants = this.preparedVariants.get(mesh);
    if (!variants) this.preparedVariants.set(mesh, variants = new WeakSet());
    variants.add(material);
    this.uploadEstimate.mark(mesh);
  }
  markBypassed(mesh, material) {
    this.firstUsePending.delete(mesh);
    // Strong sets: a failed draw left here would keep its mesh and buffers alive.
    this.critical.delete(mesh); this.speculative.delete(mesh);
    if (!material) return;
    let variants = this.bypassedVariants.get(mesh);
    if (!variants) this.bypassedVariants.set(mesh, variants = new WeakSet());
    variants.add(material);
    if (this.enqueuedAt?.delete(mesh)) PerfCounters.inc('streamedDrawJobsBypassed');
  }
  requestMaterial(mesh, material, priority = DRAW_PRIORITY.VISIBLE_SOON) {
    if (this.disposed || this.isMaterialReady(mesh, material)) return false;
    if (this.geometryVariants.pending.has(mesh)) this.cancel(mesh);
    this.setPriority(mesh, priority);
    this.stagedMaterials.set(mesh, material);
    this.enqueue(mesh);
    return true;
  }
  geometryStatus(mesh, material, geometry) {
    if (this.disposed || !this.settings.enabled) return 'unavailable';
    return this.geometryVariants.status(mesh, material, geometry);
  }
  requestGeometry(mesh, material, geometry) {
    if (this.geometryStatus(mesh, material, geometry) !== 'idle' || !mesh.parent
      || this.pending.has(mesh) || !this.isMaterialPrepared(mesh, mesh.material)
      || !this.isMaterialPrepared(mesh, material)) return false;
    this.geometryVariants.request(mesh, material, geometry);
    this.setPriority(mesh, DRAW_PRIORITY.SPECULATIVE);
    this.stagedMaterials.set(mesh, material);
    this.enqueue(mesh);
    return true;
  }
  cancelGeometry(mesh) {
    if (this.geometryVariants.pending.has(mesh)) this.cancel(mesh);
  }
  isMaterialPrepared(mesh, material) {
    return this.preparedVariants.get(mesh)?.has(material) === true;
  }
  isMaterialReady(mesh, material) {
    return !this.settings.enabled || this.preparedVariants.get(mesh)?.has(material) === true
      || this.bypassedVariants.get(mesh)?.has(material) === true;
  }
  cancel(mesh) {
    this.geometryVariants.cancel(mesh);
    this.firstUsePending.delete(mesh);
    this.critical.delete(mesh); this.speculative.delete(mesh);
    if (this.pending.delete(mesh)) {
      const job = this.compiling.get(mesh);
      this.compiling.delete(mesh);
      if (job) {
        job.materials.delete(mesh);
        if (job.materials.size === 0) this.compileJobs.delete(job);
      }
      this.cancelDiagnostics(mesh);
      this.attributeInitialization.cancel(this.initialUploadAttributes.get(mesh) ?? []);
      this.geometryUploads.cancel(mesh);
      this.textureWarmup.cancel(mesh);
      this.initialUploadAttributes.delete(mesh);
      this.initialUploadBytes.delete(mesh);
      this.stagedMaterials.delete(mesh);
    }
    if (this.hidden.has(mesh)) {
      mesh.visible = this.hidden.get(mesh);
      this.hidden.delete(mesh);
    }
  }
  flush(camera, shouldYield = null, byteLimit = this.uploadSliceBytes, budget = null, fifo = false) {
    this.revealPending();
    if (shouldYield?.()) return;
    this.publishCompiled();
    if (this.disposed || !this.settings.enabled || !this.canPrepare) return;
    if (budget?.warmup && this.loadBatch.busy) { PerfCounters.inc('streamedLoadBatchGpuWaits'); return; }
    const targets = [];
    const materials = new Map();
    const originalGeometries = new Map();
    const plannedBuffers = new Set();
    const started = performance.now();
    let uploadBytes = 0;
    // The pass itself cannot yield. Limit the batch using the last observed
    // cost, while retaining the one-job progress guarantee.
    const warming = Boolean(budget?.warmup);
    const slackMs = budget?.slack?.strictAvailable?.() ?? Infinity;
    const costKeys = [];
    let predictedCost = 0;
    const targetLimit = warming
      ? Math.max(1, Math.min(this.admission(budget), this.compileLimit - this.activeCompilingDraws))
      : this.preparationCostMs === null ? 1
        : frame.drawCosts ? Math.min(this.admission(budget), this.compileLimit - this.activeCompilingDraws)
        : Math.min(this.admission(budget), this.compileLimit - this.activeCompilingDraws,
          Math.max(1, Math.floor(slackMs / this.preparationCostMs)));
    const uploadStarted = performance.now();
    let budgetedBytes = 0;
    let meadowBytes = 0;
    let inspected = 0;
    try {
      const pinned = mesh => this.geometryUploads.jobs.has(mesh) || this.textureWarmup.jobs.has(mesh)
        || this.initialUploadAttributes.get(mesh)?.some(attribute => this.attributeInitialization.jobs.has(attribute));
      const order = fifo ? this.pending : this.priority.ordered(this.pending, pinned, mesh => this.priorityOf(mesh));
      // Gate expensive render work before removing jobs from the FIFO. Upload
      // preparation may still progress, but an aged reservation owns the next draw.
      const canDraw = estimate => warming || fifo || !budget?.settings?.enabled || this.preparationCostMs === null
        || budget.slack.strictAvailable() >= estimate;
      for (const mesh of order) {
        if (this.compiling.has(mesh)) continue;
        if (shouldYield?.() || inspected++ >= 64) break;
        const isolated = this.isolated.has(mesh) || Boolean(this.initialInstanceBudget && initialComputeDraw(mesh)?.isDormant());
        if (isolated && targets.length) break;
        let root = mesh;
        while (root.parent) root = root.parent;
        if (root !== this.scene) {
          this.cancel(mesh);
          continue;
        }
        const originalGeometry = mesh.geometry;
        mesh.geometry = this.geometryVariants.pending.get(mesh)?.geometry ?? originalGeometry;
        try {
          const texture = this.textureWarmup.advance(mesh, this.stagedMaterials.get(mesh) ?? mesh.material,
            byteLimit - uploadBytes, shouldYield, budget, uploadBytes);
          uploadBytes += texture.bytes;
          budgetedBytes += texture.bytes;
          if (!texture.ready) break;
          const attributes = this.initialUploadAttributes.get(mesh);
          const budgeted = attributes && this.attributeInitialization.supported;
          if (budgeted) {
            const result = this.attributeInitialization.advance(attributes,
              byteLimit - uploadBytes, shouldYield);
            uploadBytes += result.bytes;
            budgetedBytes += result.bytes;
            meadowBytes += result.bytes;
            if (!result.ready) break;
          }
          const staged = this.geometryUploads.advance(mesh, byteLimit - uploadBytes, shouldYield, budgeted ? attributes : []);
          uploadBytes += staged.bytes;
          budgetedBytes += staged.bytes;
          if (!staged.ready) break;
          const initial = this.initialUploadBytes.get(mesh) ?? 0;
          const estimate = this.uploadEstimate.estimate(mesh, plannedBuffers, [...(budgeted ? attributes : []), ...staged.attributes]);
          const bytes = budgeted || staged.attributes.length ? estimate.bytes : Math.max(initial, estimate.bytes);
          // An indivisible upload may exceed the local slice only if the shared budget admits it.
          if (uploadBytes + bytes > byteLimit && (targets.length || budgetedBytes > 0
              || (budget ? !budget.canPublish(uploadBytes + bytes) : byteLimit < this.uploadSliceBytes))) break;
          if (budget && bytes > budget.maxUploadBytes) PerfCounters.inc('streamedOversizedPublicationBytes', bytes);
          const key = frame.drawCosts ? this.drawCosts.classify(this.stagedMaterials.get(mesh) ?? mesh.material, bytes) : 0;
          const cost = frame.drawCosts ? this.drawCosts.estimate(key, this.preparationCostMs) : this.preparationCostMs;
          if (!canDraw(predictedCost + cost)) { PerfCounters.inc('streamedDrawCostDeferredFrames'); break; }
          for (const buffer of estimate.buffers) plannedBuffers.add(buffer);
          this.pending.delete(mesh);
          uploadBytes += bytes;
          predictedCost += cost;
          costKeys.push(key);
          targets.push(mesh);
          // In play a draw with staged buffers takes its own pass, so one frame adopts one. A load
          // batches them: alone, nearly every draw cost a whole pass.
          const ownPass = isolated || (!warming && this.initialInstanceBudget && staged.attributes.length);
          if (ownPass || targets.length >= targetLimit || uploadBytes >= byteLimit) break;
        } finally { mesh.geometry = originalGeometry; }
      }
      PerfCounters.inc('streamedInitialUploadCpuMs', performance.now() - uploadStarted);
      PerfCounters.set('meadowInitialGpuUploadMaxFrameBytes',
        Math.max(PerfCounters.get('meadowInitialGpuUploadMaxFrameBytes'), meadowBytes));
      if (budgetedBytes) PerfCounters.inc('streamedDrawInitialUploadBytes', budgetedBytes);
      if (targets.length === 0) return;
      this.waitFrames = 0;
      for (const mesh of targets) {
        const staged = this.geometryVariants.pending.get(mesh);
        if (staged) { originalGeometries.set(mesh, mesh.geometry); mesh.geometry = staged.geometry; }
        this.geometryUploads.adopt(mesh);
        materials.set(mesh, mesh.material);
      }
      for (const target of targets) target.material = this.stagedMaterials.get(target) ?? target.material;
      this.hierarchyLease ??= acquireReflectionShadowRegistry(this.scene);
      this.hierarchy = this.hierarchyLease.registry;
      const prepareStarted = performance.now();
      if (this.enqueuedAt) {
        PerfCounters.inc('streamedDrawPassRequests');
        for (const target of targets) {
          const queuedAt = this.enqueuedAt.get(target);
          if (queuedAt !== undefined) PerfCounters.inc('streamedDrawQueueWaitMs', prepareStarted - queuedAt);
        }
      }
      let pipelines = [];
      const prepared = withPreparationFrame(this.renderer, null, () => {
        try {
          if (this.initialInstanceBudget) for (const target of targets) {
            const compute = initialComputeDraw(target);
            if (compute?.isDormant()) compute.prepare();
          }
          withDrawPreparation(this.scene, targets, () => {
            pipelines = collectRenderPipelines(this.renderer, ({ object }) => targets.includes(object),
              () => this.render(camera, targets));
          }, this.hierarchy.owners);
          return true;
        } catch (error) {
          if (this.renderer._isDeviceLost) throw error;
          PerfCounters.inc('streamedDrawPreparationFailures');
          if (targets.length > 1) {
            for (const target of targets) {
              this.isolated.add(target);
              this.pending.add(target);
            }
          } else {
            const [target] = targets;
            if (this.geometryVariants.pending.has(target)) {
              this.geometryVariants.finish(target, false);
              this.critical.delete(target); this.speculative.delete(target);
              this.cancelDiagnostics(target);
            } else this.markBypassed(target, target.material);
            this.stagedMaterials.delete(target);
            this.initialUploadBytes.delete(target);
            this.attributeInitialization.release(this.initialUploadAttributes.get(target) ?? []);
            this.initialUploadAttributes.delete(target);
            console.warn('Skipping preparation for a draw.', {
              mesh: target.name || target.uuid,
              material: target.material?.name || target.material?.type,
              error,
            });
          }
          return false;
        }
      });
      if (warming) this.loadBatch.submitted();
      const preparedAt = performance.now();
      const elapsed = preparedAt - prepareStarted;
      if (elapsed > slackMs && Number.isFinite(slackMs)) {
        PerfCounters.inc('streamedDrawAtomicOverruns');
        PerfCounters.inc('streamedDrawAtomicOverrunMs', elapsed - slackMs);
      }
      const sample = Math.max(0.01, (preparedAt - prepareStarted) / targets.length);
      if (frame.drawCosts && prepared && !warming) {
        targets.forEach((mesh, i) => this.drawCosts.record(costKeys[i], mesh.material, sample));
      }
      this.preparationCostMs = this.preparationCostMs === null ? sample
        : Math.max(sample, this.preparationCostMs * 0.75 + sample * 0.25);
      PerfCounters.set('streamedDrawPreparationEstimatedMeshMs', this.preparationCostMs);
      // Count attempted publication even when a shader error forces isolation.
      PerfCounters.inc('streamedDrawInitialUploadBytes', uploadBytes - budgetedBytes);
      if (!prepared) return;
      if (this.enqueuedAt) PerfCounters.inc('streamedDrawPassCpuMs', preparedAt - prepareStarted);
      for (const target of targets) {
        this.uploadEstimate.mark(target);
        this.initialUploadBytes.delete(target);
        this.attributeInitialization.release(this.initialUploadAttributes.get(target) ?? []);
        this.initialUploadAttributes.delete(target);
      }
      this.invalidateHistory?.();
      // A draw can share a pipeline an earlier one is still compiling, so it waits for those too.
      if (pipelines.length || this.activePipelines.size) this.waitForPipelines(targets, pipelines);
      else for (const target of targets) this.publish(target, target.material);
    } catch (error) {
      this.cancelAllDiagnostics();
      this.settings = { ...this.settings, enabled: false };
      this.pending.clear(); this.compiling.clear();
      for (const job of this.compileJobs) job.materials.clear();
      this.compileJobs.clear(); this.activePipelines.clear(); this.inFlightPipelineDraws = 0;
      this.stagedMaterials.clear(); this.geometryVariants.clear(); this.initialUploadBytes.clear();
      this.critical.clear(); this.speculative.clear();
      this.attributeInitialization.cancel(); this.initialUploadAttributes.clear();
      this.geometryUploads.dispose();
      this.releaseDrawPreparationBinding?.();
      this.releaseInitialInstanceBinding?.();
      this.textureWarmup.dispose();
      this.loadBatch.dispose();
      PerfCounters.inc('streamedDrawPreparationFailures');
      console.warn('Streamed draw preparation unavailable.', error);
    } finally {
      for (const [mesh, material] of materials) mesh.material = material;
      for (const [mesh, geometry] of originalGeometries) mesh.geometry = geometry;
      PerfCounters.inc('streamedDrawPreparationMs', performance.now() - started);
    }
  }
  waitForPipelines(targets, pipelines) {
    const job = { materials: new Map(), ready: false, failed: false };
    for (const target of targets) {
      job.materials.set(target, target.material);
      this.pending.add(target);
      this.compiling.set(target, job);
    }
    // Cancellation removes a draw from the publication queue, not its GPU work.
    const materials = new Set(job.materials.values());
    for (const material of materials) {
      this.compilingMaterials.set(material, (this.compilingMaterials.get(material) ?? 0) + 1);
    }
    const tracked = [];
    for (const pipeline of pipelines) {
      const settled = Promise.resolve(pipeline).then(() => true, error => {
        job.failed = true;
        PerfCounters.inc('streamedDrawAsyncPipelineRejections');
        console.warn('Asynchronous draw pipeline preparation failed.', error);
        return false;
      });
      this.activePipelines.add(settled);
      settled.finally(() => this.activePipelines.delete(settled));
      tracked.push(settled);
    }
    if (tracked.length) {
      const drawCount = targets.length;
      this.inFlightPipelineDraws += drawCount;
      Promise.all(tracked).finally(() => {
        this.inFlightPipelineDraws = Math.max(0, this.inFlightPipelineDraws - drawCount);
      });
    }
    this.compileJobs.add(job);
    Promise.all([...this.activePipelines]).then(results => {
      // Three may reuse an earlier pending pipeline without reporting a new
      // promise. Do not certify any draw that waited on a rejected dependency.
      job.failed ||= results.includes(false);
      job.ready = true;
      if (job.materials.size === 0) this.compileJobs.delete(job);
      for (const material of materials) {
        const users = this.compilingMaterials.get(material) ?? 0;
        if (users <= 1) this.compilingMaterials.delete(material);
        else this.compilingMaterials.set(material, users - 1);
      }
    });
  }
  publishCompiled() {
    for (const job of this.compileJobs) {
      if (!job.ready) continue;
      this.compileJobs.delete(job);
      for (const [mesh, material] of job.materials) {
        if (this.compiling.get(mesh) !== job) continue;
        this.compiling.delete(mesh);
        // A material replaced meanwhile stays pending and is prepared again.
        if ((this.stagedMaterials.get(mesh) ?? mesh.material) !== material) continue;
        this.pending.delete(mesh);
        this.publish(mesh, material, !job.failed);
      }
      job.materials.clear();
    }
  }
  publish(mesh, material, success = true) {
    const geometryJob = this.geometryVariants.pending.has(mesh);
    if (geometryJob) this.geometryVariants.finish(mesh, success);
    if (!success) {
      // Preserve the established material bypass policy, but never certify a
      // rejected compilation or a speculative geometry as prepared.
      if (geometryJob) this.cancelDiagnostics(mesh);
      else this.markBypassed(mesh, material);
      this.stagedMaterials.delete(mesh);
      this.speculative.delete(mesh);
      this.critical.delete(mesh);
      PerfCounters.inc('streamedDrawPreparationFailures');
      PerfCounters.inc('streamedDrawAsyncFailedDraws');
      return;
    }
    if (this.enqueuedAt) {
      const queuedAt = this.enqueuedAt.get(mesh);
      if (queuedAt !== undefined) PerfCounters.inc('streamedDrawReadyDelayMs', performance.now() - queuedAt);
      this.enqueuedAt.delete(mesh);
      PerfCounters.inc('streamedDrawJobsCompleted');
    }
    this.markPrepared(mesh, material);
    this.stagedMaterials.delete(mesh);
    if (this.speculative.delete(mesh)) PerfCounters.inc('streamedDrawsWarmedSpeculatively');
    this.critical.delete(mesh);
    PerfCounters.inc('streamedDrawsPrepared');
  }
  hidePending() {
    for (const mesh of this.pending) {
      if (this.stagedMaterials.has(mesh) && this.isMaterialReady(mesh, mesh.material)) continue;
      if (!mesh.parent || !mesh.visible) continue;
      this.hidden.set(mesh, mesh.visible); mesh.visible = false;
    }
  }
  /** Auxiliary visibility selection can reveal a draw withheld from the main pass. */
  withPendingDrawsHidden(operation) {
    const hidden = [];
    for (const mesh of this.pending) {
      if (this.stagedMaterials.has(mesh) && this.isMaterialReady(mesh, mesh.material)) continue;
      if (!mesh.parent || !mesh.visible) continue;
      hidden.push(mesh);
      mesh.visible = false;
    }
    if (hidden.length) PerfCounters.inc('auxiliaryPendingDrawsHidden', hidden.length);
    try { return operation(); }
    finally { for (const mesh of hidden) mesh.visible = true; }
  }
  revealPending() {
    for (const [mesh, visible] of this.hidden) mesh.visible = visible;
    this.hidden.clear();
  }
  dispose() {
    this.cancelAllDiagnostics();
    this.reservation?.cancel(); this.reservation = null;
    this.releaseUpload?.(); this.releaseUpload = null;
    this.hierarchyLease?.release(); this.hierarchyLease = null; this.hierarchy = null;
    this.revealPending(); this.disposed = true; this.pending.clear();
    this.compiling.clear();
    this.compilingMaterials.clear();
    for (const job of this.compileJobs) job.materials.clear();
    this.compileJobs.clear(); this.activePipelines.clear(); this.inFlightPipelineDraws = 0;
    this.stagedMaterials.clear(); this.geometryVariants.clear(); this.initialUploadBytes.clear();
    this.critical.clear(); this.speculative.clear();
    this.attributeInitialization.cancel(); this.initialUploadAttributes.clear();
    this.geometryUploads.dispose();
    this.releaseDrawPreparationBinding?.();
    this.releaseInitialInstanceBinding?.();
    this.loadBatch.dispose();
    this.textureWarmup.dispose();
  }
}
