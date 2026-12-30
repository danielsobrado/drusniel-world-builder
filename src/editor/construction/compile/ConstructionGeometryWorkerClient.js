import { PerfCounters } from '../../performance/qa/PerfCounters.js';

const MAX_IN_FLIGHT = 2;

/** Bounded worker submissions; failure preserves shells instead of compiling on the UI thread. */
export class ConstructionGeometryWorkerClient {
  /** @param {{ workerFactory?: ?() => Worker, generator?: 'library' | 'workshop' }} [options] */
  constructor({ workerFactory = null, generator = 'workshop' } = {}) {
    this.generator = generator;
    this.pending = new Map();
    this.nextId = 1;
    this.error = null;
    this.worker = null;
    try {
      const worker = workerFactory ? workerFactory()
        : new Worker(new URL('./constructionGeometry.worker.js', import.meta.url), { type: 'module' });
      this.worker = worker;
      worker.addEventListener('message', ({ data }) => {
        if (this.worker !== worker) return;
        if (!Number.isSafeInteger(data?.id)) {
          this.fail(new Error('Construction geometry worker returned an invalid response.'));
          return;
        }
        const pending = this.pending.get(data.id);
        if (!pending) return;
        this.pending.delete(data.id);
        PerfCounters.inc('constructionGeometryRoundTripMs', performance.now() - pending.startedAt);
        if (data.error) pending.reject(new Error(data.error));
        else if (!Array.isArray(data.product?.meshes) || !data.product?.stats) {
          pending.reject(new Error('Construction geometry worker returned an invalid product.'));
        } else {
          PerfCounters.inc('constructionGeometryCompleted');
          if (Number.isFinite(data.durationMs) && data.durationMs >= 0) {
            PerfCounters.inc('constructionGeometryWorkerCpuMs', data.durationMs);
          }
          pending.resolve(data.product);
        }
      });
      for (const type of ['error', 'messageerror']) worker.addEventListener(type, event => {
        if (this.worker !== worker) return;
        event.preventDefault?.();
        this.fail(new Error(event.message ?? 'Construction geometry worker failed.'));
      });
    } catch (error) { this.fail(error); }
  }

  get available() { return Boolean(this.worker) && this.pending.size < MAX_IN_FLIGHT; }

  request(request) {
    if (!this.worker) return Promise.reject(this.error ?? new Error('Construction geometry worker unavailable.'));
    if (!this.available) return Promise.reject(new Error('Construction geometry worker is at capacity.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, startedAt: performance.now() });
      try {
        this.worker.postMessage({ id, request, generator: this.generator }, [request.groundPatch.values.buffer]);
        PerfCounters.inc('constructionGeometrySubmitted');
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  fail(error) {
    this.error = error;
    this.worker?.terminate();
    this.worker = null;
    for (const job of this.pending.values()) job.reject(error);
    this.pending.clear();
  }

  dispose() { this.fail(new Error('Construction geometry worker disposed.')); }
}
