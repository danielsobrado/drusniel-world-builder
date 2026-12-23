/**
 * Tells whether the GPU is still on the last batch submitted under this fence. A load prepares
 * far larger batches than play; stacked on a slow GPU they can outlast the driver's hang limit.
 */
export class GpuBatchFence {
  constructor(renderer) {
    this.renderer = renderer;
    this.pending = null;
  }

  get queue() {
    const backend = this.renderer?.backend;
    return backend?.isWebGPUBackend ? backend.device?.queue : null;
  }

  get busy() { return this.pending !== null && this.pending.queue === this.queue; }

  submitted() {
    const { queue } = this;
    if (!queue?.onSubmittedWorkDone) return;
    const batch = { queue };
    this.pending = batch;
    const done = () => { if (this.pending === batch) this.pending = null; };
    // A lost device rejects or throws here; its recovery owns that, the fence only opens.
    try { queue.onSubmittedWorkDone().then(done, done); } catch { done(); }
  }

  dispose() { this.pending = null; }
}
