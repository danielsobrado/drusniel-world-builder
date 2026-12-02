import { waitForInitialInstanceDraws } from './InstanceLodHandoff.js';
import { cancelInitialInstanceDraw } from '../../../render/preparation/InitialInstancePreparation.js';
import { createInstancedRenderers, disposeInstancedRenderers } from './StylizedLodRuntime.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';

/**
 * Replaces the meshes of a pool that the next write would overflow. Write to
 * `renderers`; the pool's own meshes keep drawing until `commit`, which must run
 * in the same synchronous step that publishes the new counts. `cancel` discards
 * replacements that were not committed.
 */
export class InstancePoolGrowth {
  /** @param {?object} options the pool's `createInstancedRenderers` options plus `maxCapacity` and an optional growth `counter`; null never grows */
  constructor(pool, options = null) {
    this.pool = pool;
    this.options = options;
    this.renderers = pool;
    this.replacements = new Map();
  }

  /** @param {number[]} counts instances each prototype is about to publish */
  *prepare(counts) {
    if (!this.options) return;
    const { maxCapacity, ...options } = this.options;
    for (const [index, parts] of this.pool.entries()) {
      if (!parts.length) continue;
      const current = parts[0].instanceMatrix.count;
      const required = Math.min(counts[index] ?? 0, maxCapacity);
      if (required <= current) continue;
      yield;
      let capacity = current;
      while (capacity < required) capacity *= 2;
      const [replacement] = createInstancedRenderers({ ...options, capacity: Math.min(capacity, maxCapacity),
        partsByPrototype: [options.partsByPrototype[index]], prototypeOffset: index });
      this.replacements.set(index, replacement);
      if (this.renderers === this.pool) this.renderers = [...this.pool];
      this.renderers[index] = replacement;
    }
    const draws = [...this.replacements.values()].flat();
    yield* waitForInitialInstanceDraws(draws);
    // The wait can time out. A draw still tracked then would be hidden after the old trees are gone.
    for (const mesh of draws) cancelInitialInstanceDraw(mesh);
  }

  commit() {
    for (const [index, replacement] of this.replacements) {
      const oldCap = this.pool[index]?.[0]?.instanceMatrix?.count ?? 0;
      const newCap = replacement?.[0]?.instanceMatrix?.count ?? 0;
      disposeInstancedRenderers(this.options.root, [this.pool[index]]);
      this.pool[index] = replacement;
      PerfCounters.inc(this.options.counter ?? 'treeFallbackPoolGrowths');
      PerfCounters.inc('instancePoolGrowths');
      if (newCap > oldCap) PerfCounters.inc('instancePoolCapacityAdded', newCap - oldCap);
    }
    this.replacements.clear();
    this.renderers = this.pool;
  }

  cancel() {
    disposeInstancedRenderers(this.options?.root, [...this.replacements.values()]);
    this.replacements.clear();
    this.renderers = this.pool;
  }
}
