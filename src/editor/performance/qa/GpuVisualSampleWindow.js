/** Collect unique, newly resolved timestamp samples from the current capture window. */
export class GpuVisualSampleWindow {
  constructor(profiler, now = () => performance.now()) {
    this.profiler = profiler;
    this.startedAt = now();
    this.previous = profiler?.latestSample;
    this.values = [];
  }

  observe() {
    const sample = this.profiler?.latestSample;
    if (!sample || sample === this.previous) return;
    this.previous = sample;
    if (sample.timestamp < this.startedAt || !Number.isFinite(sample.timestamp)
        || !Number.isFinite(sample.totalMs) || sample.totalMs < 0) return;
    this.values.push(sample.totalMs);
  }

  summary() {
    const sorted = [...this.values].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    return {
      gpuFrameMs: Number.isFinite(p95) ? Number(p95.toFixed(2)) : null,
      gpuSampleCount: sorted.length,
      gpuTimingSource: 'sampled WebGPU render passes (p95; excludes compute and uploads)',
    };
  }
}
