import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';

/** Nonblocking queue-completion backpressure, not a GPU pass timer. */
export class ReflectionGpuPressure {
  constructor(renderer, now = () => performance.now()) {
    this.renderer = renderer;
    this.now = now;
    this.pending = null;
    this.latencyMs = 0;
    this.disposed = false;
  }

  get queue() {
    const backend = this.renderer?.backend;
    return backend?.isWebGPUBackend ? backend.device?.queue : null;
  }

  get busy() {
    return !this.disposed && this.pending !== null && this.pending.queue === this.queue;
  }

  submitted() {
    const queue = this.queue;
    if (this.disposed || this.busy || !queue?.onSubmittedWorkDone) return;
    const job = { queue, started: this.now() };
    let submitted;
    try { submitted = queue.onSubmittedWorkDone(); }
    catch {
      PerfCounters.inc('reflectionGpuQueueErrors');
      return;
    }
    this.pending = job;
    job.promise = Promise.resolve(submitted).then(() => {
      if (!this.isCurrent(job)) return;
      this.latencyMs = Math.max(0, this.now() - job.started);
      PerfCounters.set('reflectionGpuQueueLatencyMs', this.latencyMs);
    }).catch(() => {
      // Device recovery owns errors from an invalid queue.
      if (this.isCurrent(job)) PerfCounters.inc('reflectionGpuQueueErrors');
    }).finally(() => {
      if (this.pending === job) this.pending = null;
    });
  }

  isCurrent(job) {
    return !this.disposed && this.pending === job && job.queue === this.queue;
  }

  dispose() {
    this.disposed = true;
    this.pending = null;
  }
}
