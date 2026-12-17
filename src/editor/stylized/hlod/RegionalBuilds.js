import { HlodClusterCodec } from '../../../cache/HlodClusterCodec.js';
import { createHlodClusterCacheKey } from '../../../cache/HlodClusterRecipe.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { buildRegion } from './RegionalGeometry.js';

export function regionKey({ clusterId, samples, origin }) {
  return createHlodClusterCacheKey({ kind: 'regional', clusterId,
    semanticInput: { samples, origin }, configInput: { revision: 1 } });
}

// A single speculative job owns the worker, including while its cache lookup is pending.
export class RegionalBuilds {
  constructor(cache) {
    this.cache = cache;
    this.worker = null;
    this.fallback = typeof Worker === 'undefined';
    this.pending = null;
  }

  cancel() {
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
  }

  async submit(job) {
    this.pending = job;
    try {
      if (this.cache?.enabled) {
        try {
          const key = await regionKey(job);
          if (job !== this.pending) return;
          const cached = await this.cache.get(key, HlodClusterCodec);
          if (job !== this.pending) return;
          if (cached?.clusterId === job.clusterId && cached.kind === 'regional'
              && cached.ends.length === job.samples.length) {
            PerfCounters.inc('regionalHlodCacheHits');
            this.finish(job, cached);
            return;
          }
          job.key = key;
        } catch {
          PerfCounters.inc('regionalHlodCacheErrors');
        }
      }
      if (!this.fallback) {
        try {
          this.worker ??= new Worker(new URL('./regional.worker.js', import.meta.url), { type: 'module' });
          this.worker.onmessage = ({ data }) => this.finish(job, data.mesh, data.generateMs);
          this.worker.onerror = this.worker.onmessageerror = () => {
            if (job !== this.pending) return;
            this.cancel();
            this.fallback = true;
            job.state = 'queued';
            PerfCounters.inc('regionalHlodWorkerErrors');
          };
          const { clusterId, samples, origin } = job;
          this.worker.postMessage({ clusterId, samples, origin });
          return;
        } catch {
          this.fallback = true;
          PerfCounters.inc('regionalHlodWorkerErrors');
        }
      }
      job.state = 'fallback';
    } catch (error) {
      this.cancel();
      job.state = 'failed';
      console.warn('Regional HLOD preparation failed', error);
    }
  }

  advance() {
    const job = this.pending;
    if (job?.state !== 'fallback') return;
    const start = performance.now();
    try {
      const mesh = buildRegion(job);
      this.finish(job, mesh, performance.now() - start);
    } catch (error) {
      this.cancel();
      job.state = 'failed';
      console.warn('Regional HLOD fallback failed', error);
    }
  }

  finish(job, mesh, generateMs) {
    if (job !== this.pending) return;
    this.pending = null;
    job.payload = mesh;
    job.state = mesh ? 'staging' : 'empty';
    if (job.key && mesh && generateMs !== undefined) {
      this.cache.metrics?.recordGenerate(job.key.domain, generateMs);
      this.cache.putAsync(job.key, mesh, HlodClusterCodec, { generateMs });
    }
  }
}
