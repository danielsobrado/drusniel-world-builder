import { InstanceLodRows } from './InstanceLodRows.js';
import { iterateInstanceWrites, writeInstances } from './StylizedLodRuntime.js';
import { InstancePublicationPlan } from './InstancePublicationPlan.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';

/**
 * Instances each scatter prototype reserves before it grows. Measured routes peak
 * at 704, for one bush prototype; every layer's own capacity is still its maximum.
 */
export const SCATTER_START_CAPACITY = 1024;

const RETIRED = Object.freeze([]);
const NO_CHANGES = new Map();

function sameRepresentations(a, b) {
  return a.length === b.length && a.every((row, index) => row.band === b[index].band
    && row.fade === b[index].fade && row.ditherDirection === b[index].ditherDirection);
}

/** A chunk plan entry's drawn representations, every non-near band on the proxy renderers. */
export function drawnRepresentations(entry) {
  const drawn = [];
  for (const { band, fade, ditherDirection = 1 } of entry?.representations ?? []) {
    if (band !== 'culled' && fade > 0) drawn.push({ band: band === 'near' ? 'near' : 'proxy', fade, ditherDirection });
  }
  return drawn;
}

/**
 * Retained near/proxy rows of a chunked scatter layer. A rebuild stages each
 * resident chunk; one whose manifest and fades did not move costs a comparison
 * and keeps its records, matrices and rows. Nothing reaches the storage or the
 * GPU until `commit`, so an abandoned rebuild leaves the last publication whole.
 */
export class ScatterInstanceRows {
  /**
   * @param {string} name counter prefix
   * @param {(placement: object) => THREE.Matrix4} matrixFor
   * @param {(placement: object) => object} appearanceFor the row's seed, tint and surface fields
   */
  constructor(name, matrixFor, appearanceFor) {
    this.name = name;
    this.matrixFor = matrixFor;
    this.appearanceFor = appearanceFor;
    this.chunks = new Map();
    this.storage = [];
    this.rows = new WeakMap();
    this.anchorX = null;
    this.anchorZ = null;
  }

  begin() {
    return { chunks: new Map(), changes: [], manifestsChanged: false };
  }

  /** Matrix, appearance and one stable row identity per representation of a cross-fade. */
  placementRows(placement) {
    let rows = this.rows.get(placement);
    if (!rows) {
      rows = { matrix: this.matrixFor(placement), appearance: this.appearanceFor(placement), slots: [] };
      this.rows.set(placement, rows);
    }
    return rows;
  }

  change(job, placement, slot, representations) {
    (job.changes[placement.prototypeIndex] ??= new Map()).set(slot, representations);
  }

  *retire(job, { manifest, representations }) {
    if (representations.length === 0) return;
    for (const placement of manifest) {
      yield;
      const { slots } = this.placementRows(placement);
      for (let index = 0; index < representations.length; index += 1) this.change(job, placement, slots[index], RETIRED);
    }
  }

  /**
   * @param {object} job from `begin`
   * @param {string} key chunk key
   * @param {ReadonlyArray<object>} manifest same array while the chunk's content is unchanged
   * @param {ReadonlyArray<object>} representations from `drawnRepresentations`
   */
  *stageChunk(job, key, manifest, representations) {
    const published = this.chunks.get(key);
    job.chunks.set(key, { manifest, representations });
    if (published?.manifest !== manifest) job.manifestsChanged = true;
    else if (sameRepresentations(published.representations, representations)) return;
    if (published) yield* this.retire(job, published);
    for (const placement of manifest) {
      yield;
      const rows = this.placementRows(placement);
      for (const [index, representation] of representations.entries()) {
        const slot = rows.slots[index] ??= {};
        this.change(job, placement, slot, [{
          ...rows.appearance,
          objectId: slot,
          band: representation.band,
          matrix: rows.matrix,
          fade: representation.fade,
          quantizedFade: Math.fround(representation.fade),
          ditherDirection: representation.ditherDirection,
        }]);
      }
    }
  }

  /** Retire whatever chunks this rebuild did not stage. */
  *stageRetired(job) {
    for (const [key, published] of this.chunks) {
      if (job.chunks.has(key)) continue;
      job.manifestsChanged = true;
      yield* this.retire(job, published);
    }
  }

  /** Rows each prototype's `band` will hold once `job` is published. */
  requestedCounts(job, band) {
    const length = Math.max(this.storage.length, job.changes.length);
    return Array.from({ length }, (_, prototype) => (this.storage[prototype] ?? new InstanceLodRows(['near', 'proxy']))
      .countAfter(band, job.changes[prototype] ?? NO_CHANGES));
  }

  /**
   * Publish a staged rebuild. Moving the anchor offsets every matrix, so that write
   * is complete; every other write visits only its changed rows, and instance
   * bounds tighten again at that anchor move.
   *
   * @param {?{ near: Map, proxy: Map }} [grown] prototypes whose new, empty meshes need every row
   * @returns {{ near: number, proxy: number, manifestsChanged: boolean }}
   */
  commit(job, nearRenderers, proxyRenderers, anchor, forceFull = false, grown = null) {
    const rebased = anchor.x !== this.anchorX || anchor.z !== this.anchorZ;
    this.anchorX = anchor.x;
    this.anchorZ = anchor.z;
    const near = [], proxy = [], nearRows = [], proxyRows = [];
    let changedRows = 0;
    for (let prototype = 0; prototype < nearRenderers.length; prototype += 1) {
      const storage = this.storage[prototype] ??= new InstanceLodRows(['near', 'proxy']);
      const plan = storage.patch(job.changes[prototype] ?? NO_CHANGES, 0);
      near.push(plan.buckets.near);
      proxy.push(plan.buckets.proxy);
      nearRows.push(grown?.near?.has(prototype) ? null : plan.changedRows.near);
      proxyRows.push(grown?.proxy?.has(prototype) ? null : plan.changedRows.proxy);
      changedRows += plan.changedRows.near.length + plan.changedRows.proxy.length;
    }
    PerfCounters.inc(`${this.name}RowsChanged`, changedRows);
    const nearCount = writeInstances(nearRenderers, near, anchor, rebased || forceFull ? null : nearRows);
    const proxyCount = writeInstances(proxyRenderers, proxy, anchor, rebased || forceFull ? null : proxyRows);
    this.chunks = job.chunks;
    return { near: nearCount, proxy: proxyCount, manifestsChanged: job.manifestsChanged };
  }

  /** Publish a staged rebuild's rows alone, for a layer that writes its meshes from a selection of them. */
  *publishRows(job, prototypes) {
    const nextStorage = this.storage.slice();
    let near = 0, changedRows = 0;
    for (let prototype = 0; prototype < prototypes; prototype++) {
      const changes = job.changes[prototype], old = this.storage[prototype];
      const storage = nextStorage[prototype] = !old ? new InstanceLodRows(['near', 'proxy'])
        : changes?.size ? yield* old.fork() : old;
      if (changes?.size) {
        const plan = yield* storage.iteratePatch(changes, 0);
        changedRows += plan.changedRows.near.length;
      }
      near += storage.buckets.near.length;
      yield;
    }
    this.storage = nextStorage;
    this.chunks = job.chunks;
    PerfCounters.inc(`${this.name}RowsChanged`, changedRows);
    return { near };
  }

  /** Assemble replacement storage and attribute rows without changing published data. */
  *prepareCommit(job, nearRenderers, proxyRenderers, anchor, forceFull = false, grown = null) {
    const rebased = anchor.x !== this.anchorX || anchor.z !== this.anchorZ;
    const nextStorage = this.storage.slice();
    const near = [], proxy = [], nearRows = [], proxyRows = [];
    let changedRows = 0;
    for (let prototype = 0; prototype < nearRenderers.length; prototype++) {
      const changes = job.changes[prototype];
      const old = this.storage[prototype];
      const storage = !old ? new InstanceLodRows(['near', 'proxy']) : changes?.size ? yield* old.fork() : old;
      nextStorage[prototype] = storage;
      const plan = changes?.size ? yield* storage.iteratePatch(changes, 0)
        : storage.plan(0, { ...storage.versions }, { near: [], proxy: [] });
      near.push(plan.buckets.near);
      proxy.push(plan.buckets.proxy);
      nearRows.push(grown?.near?.has(prototype) ? null : plan.changedRows.near);
      proxyRows.push(grown?.proxy?.has(prototype) ? null : plan.changedRows.proxy);
      changedRows += plan.changedRows.near.length + plan.changedRows.proxy.length;
      yield;
    }
    const publication = new InstancePublicationPlan();
    let handedOff = false;
    try {
      const nearCount = yield* iterateInstanceWrites(nearRenderers, near, anchor, rebased || forceFull ? null : nearRows, publication);
      const proxyCount = yield* iterateInstanceWrites(proxyRenderers, proxy, anchor, rebased || forceFull ? null : proxyRows, publication);
      const finish = () => {
        this.anchorX = anchor.x;
        this.anchorZ = anchor.z;
        this.storage = nextStorage;
        this.chunks = job.chunks;
        PerfCounters.inc(`${this.name}RowsChanged`, changedRows);
        return { near: nearCount, proxy: proxyCount, manifestsChanged: job.manifestsChanged };
      };
      handedOff = true;
      return {
        bytes: () => publication.bytes(),
        commit: () => { publication.commit(); return finish(); },
        *publish(getBudget) { yield* publication.publish(getBudget); return finish(); },
        discard: () => publication.discard(),
      };
    } finally {
      if (!handedOff) publication.discard();
    }
  }

  /** Every staged placement, in stage order. */
  placements() {
    const placements = [];
    for (const { manifest } of this.chunks.values()) {
      for (const placement of manifest) placements.push(placement);
    }
    return placements;
  }
}
