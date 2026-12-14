import { DRAW_PRIORITY } from './DrawPreparationPriority.js';
import { drawFamily } from './DrawFamily.js';
import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';

/**
 * Warms the draws boot deferred (dormant pools) whose families QA routes showed
 * are needed early — the recorded "what to warm" list, never every variant. Work is
 * SPECULATIVE: it takes leftover preparation turns and never holds readiness.
 */
export class DeferredDrawWarmup {
  constructor({ scene, preparation, families = [], maxLeases = 2, timeoutMs = 30000, now = () => performance.now() }) {
    Object.assign(this, { scene, preparation, maxLeases, timeoutMs, now });
    this.families = new Set(families);
    this.queue = [];
    this.queueHead = 0;
    this.leases = new Map();
    this.started = false;
  }

  /** Collects candidates once, after boot warmup has marked what it deferred. */
  start() {
    if (this.started || !this.families.size || !this.preparation?.settings?.enabled) return;
    this.started = true;
    this.scene.traverse(object => {
      if (object.isMesh && object.userData.deferInitialPreparation && this.families.has(drawFamily(object))) this.queue.push(object);
    });
    PerfCounters.inc('deferredWarmupCandidates', this.queue.length);
  }

  update({ paused = false } = {}) {
    for (const [mesh, lease] of this.leases) {
      const expired = this.now() >= lease.deadline;
      if (!lease.ready() && !expired) continue;
      if (expired) PerfCounters.inc('deferredWarmupTimeouts');
      lease.release();
      this.leases.delete(mesh);
    }
    if (paused) return;
    // Non-lease registrations and stale candidates also consume a bounded turn.
    const available = this.maxLeases - this.leases.size;
    for (let visited = 0; visited < available && this.queueHead < this.queue.length; visited++) {
      const mesh = this.queue[this.queueHead];
      this.queue[this.queueHead++] = null;
      // Already populated (and registered by its view) or removed: nothing to warm.
      if (!mesh.parent || !mesh.userData.deferInitialPreparation
        || this.preparation.isMaterialReady(mesh, mesh.material)) continue;
      const lease = this.preparation.acquireInitialInstanceHandoff(mesh, DRAW_PRIORITY.SPECULATIVE);
      if (lease) this.leases.set(mesh, { ...lease, deadline: this.now() + this.timeoutMs });
      else this.preparation.register(mesh, { priority: DRAW_PRIORITY.SPECULATIVE });
      PerfCounters.inc('deferredWarmupRequests');
    }
    if (this.queueHead === this.queue.length) {
      this.queue.length = 0;
      this.queueHead = 0;
    }
  }

  dispose() {
    for (const lease of this.leases.values()) lease.release();
    this.leases.clear();
    this.queue.length = 0;
    this.queueHead = 0;
  }
}
