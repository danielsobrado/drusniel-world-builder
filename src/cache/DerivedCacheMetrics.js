import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';

export const PERF_COUNTER_DDC_REQUESTS = 'ddcRequests';
export const PERF_COUNTER_DDC_MEMORY_HITS = 'ddcMemoryHits';
export const PERF_COUNTER_DDC_PERSISTENT_HITS = 'ddcPersistentHits';
export const PERF_COUNTER_DDC_MISSES = 'ddcMisses';
export const PERF_COUNTER_DDC_WRITES = 'ddcWrites';
export const PERF_COUNTER_DDC_WRITE_BYTES = 'ddcWriteBytes';
export const PERF_COUNTER_DDC_COMPRESSION_SAVED_BYTES = 'ddcCompressionSavedBytes';
export const PERF_COUNTER_DDC_HIT_BYTES = 'ddcHitBytes';
export const PERF_COUNTER_DDC_CORRUPT_DISCARDS = 'ddcCorruptDiscards';
export const PERF_COUNTER_DDC_QUOTA_SKIPS = 'ddcQuotaSkips';
export const PERF_COUNTER_DDC_WRITE_BACKPRESSURE_DROPS = 'ddcWriteBackpressureDrops';
export const PERF_COUNTER_DDC_QUEUED_WRITES = 'ddcQueuedWrites';
export const PERF_COUNTER_DDC_DRAINED_WRITES = 'ddcDrainedWrites';
export const PERF_COUNTER_DDC_LOOKUP_MS = 'ddcLookupMs';
export const PERF_COUNTER_DDC_DECODE_MS = 'ddcDecodeMs';
export const PERF_COUNTER_DDC_ENCODE_MS = 'ddcEncodeMs';
export const PERF_COUNTER_DDC_WRITE_MS = 'ddcWriteMs';
export const PERF_COUNTER_DDC_GENERATE_MS = 'ddcGenerateMs';
export const PERF_COUNTER_DDC_SAVED_GENERATE_MS = 'ddcSavedGenerateMs';

const LATENCY_RING_CAPACITY = 256;

class LatencyRing {
  constructor(capacity = LATENCY_RING_CAPACITY) {
    this.values = new Float64Array(capacity);
    this.count = 0;
    this.cursor = 0;
  }

  push(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.values[this.cursor] = ms;
    this.cursor = (this.cursor + 1) % this.values.length;
    if (this.count < this.values.length) this.count += 1;
  }

  percentiles() {
    if (this.count === 0) {
      return { count: 0, p50: 0, p95: 0, p99: 0 };
    }
    const sorted = Array.from(this.values.subarray(0, this.count)).sort((a, b) => a - b);
    const pick = (p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
    return {
      count: this.count,
      p50: pick(0.5),
      p95: pick(0.95),
      p99: pick(0.99),
    };
  }
}

function createDomainBucket() {
  return {
    requests: 0,
    memoryHits: 0,
    persistentHits: 0,
    misses: 0,
    writes: 0,
    writeBytes: 0,
    compressionSavedBytes: 0,
    hitBytes: 0,
    evictedCount: 0,
    evictedBytes: 0,
    corruptDiscards: 0,
    quotaSkips: 0,
    queuedWrites: 0,
    drainedWrites: 0,
    writeBackpressureDrops: 0,
    staleRejected: 0,
    determinismMismatches: 0,
    lookupMs: 0,
    decodeMs: 0,
    encodeMs: 0,
    writeMs: 0,
    generateMs: 0,
    savedGenerateMs: 0,
  };
}

function createLatencySeries() {
  return {
    lookup: new LatencyRing(),
    decode: new LatencyRing(),
    generate: new LatencyRing(),
    encode: new LatencyRing(),
    write: new LatencyRing(),
  };
}

export class DerivedCacheMetrics {
  constructor({ publishToPerfCounters = true } = {}) {
    this.publishToPerfCounters = publishToPerfCounters;
    this.byDomain = new Map();
    this.totals = createDomainBucket();
    this.latencies = createLatencySeries();
  }

  domainBucket(domain) {
    let bucket = this.byDomain.get(domain);
    if (!bucket) {
      bucket = createDomainBucket();
      this.byDomain.set(domain, bucket);
    }
    return bucket;
  }

  incPerf(counter, amount) {
    if (this.publishToPerfCounters && Number.isFinite(amount) && amount !== 0) {
      PerfCounters.inc(counter, amount);
    }
  }

  recordHit(tier, domain, { bytes = 0, lookupMs = 0, decodeMs = 0, savedGenerateMs = 0 } = {}) {
    const bucket = this.domainBucket(domain);
    bucket.requests += 1;
    this.totals.requests += 1;
    this.incPerf(PERF_COUNTER_DDC_REQUESTS, 1);

    if (tier === 'memory') {
      bucket.memoryHits += 1;
      this.totals.memoryHits += 1;
      this.incPerf(PERF_COUNTER_DDC_MEMORY_HITS, 1);
    } else {
      bucket.persistentHits += 1;
      this.totals.persistentHits += 1;
      this.incPerf(PERF_COUNTER_DDC_PERSISTENT_HITS, 1);
      this.latencies.lookup.push(lookupMs);
      this.latencies.decode.push(decodeMs);
    }

    bucket.hitBytes += bytes;
    this.totals.hitBytes += bytes;
    this.incPerf(PERF_COUNTER_DDC_HIT_BYTES, bytes);

    bucket.lookupMs += lookupMs;
    this.totals.lookupMs += lookupMs;
    this.incPerf(PERF_COUNTER_DDC_LOOKUP_MS, lookupMs);

    bucket.decodeMs += decodeMs;
    this.totals.decodeMs += decodeMs;
    this.incPerf(PERF_COUNTER_DDC_DECODE_MS, decodeMs);

    bucket.savedGenerateMs += savedGenerateMs;
    this.totals.savedGenerateMs += savedGenerateMs;
    this.incPerf(PERF_COUNTER_DDC_SAVED_GENERATE_MS, savedGenerateMs);
  }

  recordMiss(domain, { lookupMs = 0 } = {}) {
    const bucket = this.domainBucket(domain);
    bucket.requests += 1;
    bucket.misses += 1;
    bucket.lookupMs += lookupMs;
    this.totals.requests += 1;
    this.totals.misses += 1;
    this.totals.lookupMs += lookupMs;
    if (lookupMs > 0) this.latencies.lookup.push(lookupMs);
    this.incPerf(PERF_COUNTER_DDC_REQUESTS, 1);
    this.incPerf(PERF_COUNTER_DDC_MISSES, 1);
    this.incPerf(PERF_COUNTER_DDC_LOOKUP_MS, lookupMs);
  }

  recordGenerate(domain, durationMs) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    const bucket = this.domainBucket(domain);
    bucket.generateMs += durationMs;
    this.totals.generateMs += durationMs;
    this.latencies.generate.push(durationMs);
    this.incPerf(PERF_COUNTER_DDC_GENERATE_MS, durationMs);
  }

  recordWrite(domain, {
    bytes = 0,
    compressionSavedBytes = 0,
    encodeMs = 0,
    writeMs = 0,
    evictedCount = 0,
    evictedBytes = 0,
  } = {}) {
    const bucket = this.domainBucket(domain);
    const saved = Math.max(0, compressionSavedBytes);
    bucket.writes += 1;
    bucket.writeBytes += bytes;
    bucket.compressionSavedBytes += saved;
    bucket.encodeMs += encodeMs;
    bucket.writeMs += writeMs;
    bucket.evictedCount += evictedCount;
    bucket.evictedBytes += evictedBytes;

    this.totals.writes += 1;
    this.totals.writeBytes += bytes;
    this.totals.compressionSavedBytes += saved;
    this.totals.encodeMs += encodeMs;
    this.totals.writeMs += writeMs;
    this.totals.evictedCount += evictedCount;
    this.totals.evictedBytes += evictedBytes;

    this.latencies.encode.push(encodeMs);
    this.latencies.write.push(writeMs);

    this.incPerf(PERF_COUNTER_DDC_WRITES, 1);
    this.incPerf(PERF_COUNTER_DDC_WRITE_BYTES, bytes);
    this.incPerf(PERF_COUNTER_DDC_COMPRESSION_SAVED_BYTES, saved);
    this.incPerf(PERF_COUNTER_DDC_ENCODE_MS, encodeMs);
    this.incPerf(PERF_COUNTER_DDC_WRITE_MS, writeMs);
  }

  recordCorrupt(domain) {
    const bucket = this.domainBucket(domain);
    bucket.corruptDiscards += 1;
    this.totals.corruptDiscards += 1;
    this.incPerf(PERF_COUNTER_DDC_CORRUPT_DISCARDS, 1);
  }

  recordQuotaSkip(domain) {
    const bucket = this.domainBucket(domain);
    bucket.quotaSkips += 1;
    this.totals.quotaSkips += 1;
    this.incPerf(PERF_COUNTER_DDC_QUOTA_SKIPS, 1);
  }

  /** A write that found every slot taken and waits for one. */
  recordWriteQueued(domain) {
    this.domainBucket(domain).queuedWrites += 1;
    this.totals.queuedWrites += 1;
    this.incPerf(PERF_COUNTER_DDC_QUEUED_WRITES, 1);
  }

  /** A queued write that was saved. It counts under `writes` too. */
  recordWriteDrained(domain) {
    this.domainBucket(domain).drainedWrites += 1;
    this.totals.drainedWrites += 1;
    this.incPerf(PERF_COUNTER_DDC_DRAINED_WRITES, 1);
  }

  /** A write lost under pressure: the queue had no room for it, or dropped it for a newer one. */
  recordWriteBackpressureDrop(domain) {
    const bucket = this.domainBucket(domain);
    bucket.writeBackpressureDrops += 1;
    this.totals.writeBackpressureDrops += 1;
    this.incPerf(PERF_COUNTER_DDC_WRITE_BACKPRESSURE_DROPS, 1);
  }

  recordStaleRejected(domain) {
    const bucket = this.domainBucket(domain);
    bucket.staleRejected += 1;
    this.totals.staleRejected += 1;
  }

  recordDeterminismMismatch(domain) {
    const bucket = this.domainBucket(domain);
    bucket.determinismMismatches += 1;
    this.totals.determinismMismatches += 1;
  }

  snapshot() {
    const domains = {};
    for (const [domain, bucket] of this.byDomain.entries()) {
      const hits = bucket.memoryHits + bucket.persistentHits;
      const overheadMs = bucket.lookupMs + bucket.decodeMs + bucket.encodeMs + bucket.writeMs;
      domains[domain] = {
        ...bucket,
        hitRate: bucket.requests > 0 ? hits / bucket.requests : 0,
        netSavedMs: bucket.savedGenerateMs - overheadMs,
      };
    }
    const totalHits = this.totals.memoryHits + this.totals.persistentHits;
    const totalOverheadMs = this.totals.lookupMs
      + this.totals.decodeMs
      + this.totals.encodeMs
      + this.totals.writeMs;
    return {
      totals: {
        ...this.totals,
        hitRate: this.totals.requests > 0 ? totalHits / this.totals.requests : 0,
        netSavedMs: this.totals.savedGenerateMs - totalOverheadMs,
      },
      latenciesMs: {
        lookup: this.latencies.lookup.percentiles(),
        decode: this.latencies.decode.percentiles(),
        generate: this.latencies.generate.percentiles(),
        encode: this.latencies.encode.percentiles(),
        write: this.latencies.write.percentiles(),
      },
      domains,
    };
  }
}
