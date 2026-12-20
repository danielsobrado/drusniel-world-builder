import { digestBytes, prototypeDigest } from './closeSource.js';
import { readDetailIndex } from './closePack.js';
import { createDetailBatch, detailBytes } from './closeDetailBatch.js';

async function fetchData(url, signal) {
  for (let attempt = 0; ; ++attempt) {
    try {
      const reply = await fetch(url, { signal });
      if (reply.ok) return reply;
      if (reply.status >= 500 && attempt === 0) continue;
      throw new Error('Detail HTTP ' + reply.status);
    } catch (error) {
      if (signal.aborted || attempt || !(error instanceof TypeError)) throw error;
    }
  }
}

export class CloseResidency {
  constructor(settings, root, terrain) {
    this.settings = settings;
    this.base = new URL('assets/close-foliage/', new URL(root, globalThis.location.href));
    this.terrain = terrain;
    this.renderer = terrain.renderer;
    this.device = this.renderer?.backend?.device;
    this.abort = new AbortController();
    this.cache = new Map();
    this.quarantine = new Set();
    this.queue = [];
    this.pending = new Map();
    this.sources = new WeakMap();
    this.stats = { residentBytes: 0, pendingBytes: 0, peakBytes: 0, uploads: 0, errors: 0, evictions: 0, loaded: 0 };
  }

  current() {
    return !this.abort.signal.aborted && this.terrain.renderer === this.renderer && this.renderer?.backend?.device === this.device;
  }

  fail(key, error) {
    if (!this.current() || this.quarantine.has(key)) return;
    this.stats.errors++;
    this.quarantine.add(key);
    console.warn('[closeFoliage] Keeping original geometry', { key, reason: error.message });
  }

  async start() {
    try {
      const response = await fetchData(new URL('manifest.json', this.base), this.abort.signal);
      const manifest = await response.json();
      if (this.current()) this.index = readDetailIndex(manifest);
    } catch (error) { this.fail('manifest', error); }
  }

  request(row, variant, time) {
    const key = row.key + ':' + variant, record = this.index?.get(key);
    if (!record || this.quarantine.has(key)) return;
    const resident = this.cache.get(key);
    if (resident) {
      if (resident.source !== row.mesh) this.evict(key);
      else { resident.used = time; return; }
    }
    const budget = this.settings.budget;
    if (this.pending.has(key) || this.pending.size >= budget.pendingReads) return;
    const capacity = this.settings.tiers[row.tier].count;
    const bytes = detailBytes(row.mesh, record, capacity);
    if (!capacity || bytes > budget.uploadBytesPerFrame || bytes > Math.min(budget.cpuBytes, budget.gpuBytes)) return;
    for (const [old, batch] of [...this.cache].sort((a,b) => a[1].used - b[1].used || a[0].localeCompare(b[0]))) {
      if (this.stats.residentBytes + this.stats.pendingBytes + bytes <= budget.cpuBytes) break;
      if (!batch.pinned) this.evict(old);
    }
    if (this.stats.residentBytes + this.stats.pendingBytes + bytes > budget.cpuBytes) return;
    this.pending.set(key, bytes);
    this.stats.pendingBytes += bytes;
    this.load(row, key, record, bytes, capacity).catch(error => {
      this.release(key);
      this.fail(key, error);
    });
  }

  async load(row, key, record, bytes, capacity) {
    let hash = this.sources.get(row.part);
    if (!hash) {
      hash = prototypeDigest(row);
      this.sources.set(row.part, hash);
    }
    if (await hash !== record.prototypeHash) throw new Error('Stale prototype');
    if (!this.current() || !row.mesh.parent) return this.release(key);
    const response = await fetchData(new URL(record.hash + '.bin', this.base), this.abort.signal);
    const data = await response.arrayBuffer();
    if (data.byteLength !== record.bytes || await digestBytes(data) !== record.hash) throw new Error('Checksum mismatch');
    if (!this.current() || !row.mesh.parent) return this.release(key);
    this.queue.push({ row, record, bytes, key, capacity, data });
  }

  release(key) {
    this.stats.pendingBytes -= this.pending.get(key) ?? 0;
    this.pending.delete(key);
  }

  evict(key) {
    const entry = this.cache.get(key);
    entry.dispose();
    this.cache.delete(key);
    this.stats.residentBytes -= entry.bytes;
    this.stats.evictions++;
  }

  admit(time, publication) {
    const item = this.queue[0];
    if (!item) return;
    const { row, record, key, bytes, capacity, data } = item;
    if (publication?.canPublish && !publication.canPublish(bytes)) return;
    this.queue.shift();
    this.release(key);
    if (!row.mesh.parent || !this.current()) return;
    const budget = this.settings.budget;
    const limit = Math.min(budget.gpuBytes, budget.cpuBytes - this.stats.pendingBytes);
    for (const [old, batch] of [...this.cache].sort((a,b) => a[1].used - b[1].used || a[0].localeCompare(b[0]))) {
      if (this.stats.residentBytes + bytes <= limit) break;
      if (!batch.pinned) this.evict(old);
    }
    if (this.stats.residentBytes + bytes > limit) return;
    try {
      const batch = createDetailBatch(row.mesh, record, data, capacity, this.terrain.drawPreparation, this.renderer);
      this.cache.set(key, Object.assign(batch, { bytes, used: time }));
      this.stats.residentBytes += bytes;
      this.stats.peakBytes = Math.max(this.stats.peakBytes, this.stats.residentBytes);
      this.stats.uploads += bytes;
      this.stats.loaded++;
    } catch (error) { this.fail(key, error); }
  }

  dispose() {
    this.abort.abort();
    for (const key of this.cache.keys()) this.evict(key);
    this.queue.length = 0;
    this.pending.clear();
    this.stats.pendingBytes = 0;
  }
}
