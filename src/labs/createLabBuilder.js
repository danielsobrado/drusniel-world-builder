import { frame } from '../config/FrameArchitecture.js';
import { serializeCanonicalRecipe } from '../cache/DerivedCacheKey.js';
import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';
import { WorkerPriorityQueue } from '../editor/world/WorkerPriorityQueue.js';
import { LabError } from './LabError.js';
import { runLabJob } from './runLabJob.js';

/** Jobs a thread holds at once: one that runs and one that waits, so that distance still decides about the rest. */
const JOBS_A_LANE = 2;
/** Threads that may die before the calling thread builds instead. */
const DEATHS = 2;

const spawn = () => new Worker(new URL('./lab.worker.js', import.meta.url), { type: 'module' });

/**
 * Builds the meshes of every lab on a small set of threads that they share (contract.d.ts, `LabBuilder`).
 *
 * Threads start with the first job. One that dies is replaced, and its jobs are built again; after a second death, or
 * where there are no workers, the calling thread builds them, one a turn: slower frames, the same meshes.
 */
class LabBuilder {
  #workerFactory;
  #cache;
  #lanes = [];
  #queue = new WorkerPriorityQueue();
  /** Unfinished jobs by their key, and those a thread has by their id. */
  #jobs = new Map();
  #limits;
  #loading = false;
  #deaths = 0;
  #degraded = false;
  #inline = null;
  #disposed = false;
  #nextId = 1;
  #finished = { count: 0, bytes: 0 };

  constructor({ workerFactory = typeof Worker === 'undefined' ? null : spawn, lanes = 1, loadingLanes = lanes, cache = null } = {}) {
    this.#workerFactory = workerFactory;
    this.#cache = cache;
    this.#limits = { play: Math.max(1, lanes), loading: Math.max(1, lanes, loadingLanes) };
    this.#degraded = !workerFactory;
  }

  get #laneLimit() {
    return this.#loading ? this.#limits.loading : this.#limits.play;
  }

  get state() {
    const running = this.#jobs.size - this.#queue.length, mean = this.#finished.count ? this.#finished.bytes / this.#finished.count : 0;
    return { queued: this.#queue.length, running, bytesPending: Math.round(mean * this.#jobs.size), degraded: this.#degraded };
  }

  /** Jobs that can be with the threads at once. More only wait here. */
  get capacity() {
    return this.#laneLimit * JOBS_A_LANE;
  }

  build(lab, input, { levels, options, ground = null, priority = 0, signal } = {}) {
    if (this.#disposed) return Promise.reject(new LabError('disposed', lab, 'The lab builder was disposed.'));
    if (signal?.aborted) return Promise.reject(signal.reason);
    let key;
    try {
      key = serializeCanonicalRecipe({ lab, input, levels, options, ground });
    } catch (error) {
      return Promise.reject(new LabError('invalid_recipe', lab, error.message, { cause: error }));
    }
    return new Promise((resolve, reject) => {
      let job = this.#jobs.get(key);
      if (!job) {
        job = { id: this.#nextId++, key, priority, order: { lab, input, levels, options, ground }, waiting: new Set(), since: performance.now() };
        this.#jobs.set(key, job);
        this.#queue.push(job);
      } else if (priority < job.priority) {
        this.#queue.reprioritize(job, priority);
      }
      const stop = () => {
        job.waiting.delete(waiter);
        // One that a thread has cannot be stopped: it is finished, kept and given to nobody.
        if (job.waiting.size === 0 && this.#queue.remove(job.id)) this.#jobs.delete(key);
        reject(signal.reason);
      };
      const settle = (then) => (value) => { signal?.removeEventListener('abort', stop); then(value); };
      const waiter = { resolve: settle(resolve), reject: settle(reject) };
      job.waiting.add(waiter);
      signal?.addEventListener('abort', stop, { once: true });
      this.#dispatch();
    });
  }

  /** @param {(job: { key: string, priority: number }) => number | undefined} score a new priority, or undefined to keep it */
  reprioritize(score) {
    this.#queue.reprioritizeAll([...this.#queue], score);
  }

  /** While a load is boosted all lanes may work. */
  setLoading(active) {
    if (active === this.#loading || this.#disposed) return;
    this.#loading = active;
    this.#dispatch();
  }

  #dispatch() {
    while (!this.#degraded && this.#queue.length > 0) {
      const lane = this.#freeLane();
      if (!lane) break;
      const job = this.#queue.shift();
      lane.jobs.set(job.id, job);
      job.sentAt = performance.now();
      try {
        lane.worker.postMessage({ type: 'build', id: job.id, ...job.order });
      } catch (error) {
        lane.jobs.delete(job.id);
        this.#settle(job, 'reject', new LabError('invalid_recipe', job.order.lab, error.message, { cause: error }));
      }
    }
    // Also when no thread could be started just now.
    if (this.#degraded && this.#queue.length > 0) this.#inline ??= this.#buildHere().finally(() => { this.#inline = null; this.#dispatch(); });
  }

  /** The thread with the least to do, a new one before a second job for an old one. One that a load has added rests during play. */
  #freeLane() {
    const [least] = this.#lanes.slice(0, this.#laneLimit).sort((a, b) => a.jobs.size - b.jobs.size);
    if (least?.jobs.size === 0) return least;
    if (this.#lanes.length < this.#laneLimit) return this.#open() ?? null;
    return least.jobs.size < JOBS_A_LANE ? least : null;
  }

  #open() {
    let worker;
    try {
      worker = this.#workerFactory();
    } catch (error) {
      this.#degrade('Lab workers are unavailable.', error);
      return null;
    }
    const lane = { worker, jobs: new Map() };
    worker.addEventListener('message', ({ data }) => this.#receive(lane, data));
    worker.addEventListener('error', (event) => this.#bury(lane, event.message || 'A lab worker failed.'));
    worker.addEventListener('messageerror', () => this.#bury(lane, 'An answer of a lab worker could not be read.'));
    worker.postMessage({ type: 'open', cache: this.#cache, touchDelayMs: frame.labBatchTouches ? frame.lab.touchDelayMs : 0 });
    this.#lanes.push(lane);
    return lane;
  }

  #receive(lane, { id, meshes, error, hit, readMs = 0, buildMs = 0, lookupMs = 0, decodeMs = 0, laneWaitMs = 0 }) {
    const job = lane.jobs.get(id);
    if (!job) return;
    lane.jobs.delete(id);
    PerfCounters.inc('labMainQueueMs', Math.max(0, job.sentAt - job.since));
    PerfCounters.inc('labWorkerQueueMs', laneWaitMs);
    PerfCounters.inc('labStoreLookupMs', lookupMs);
    PerfCounters.inc('labMeshDecodeMs', decodeMs);
    if (error) this.#settle(job, 'reject', new LabError(error.code ?? 'generation_failed', error.lab ?? job.order.lab, error.message));
    else this.#deliver(job, { meshes, hit, readMs, buildMs });
    this.#dispatch();
  }

  #deliver(job, { meshes, hit, readMs, buildMs }) {
    this.#finished.count += 1;
    this.#finished.bytes += meshes.reduce((sum, { bytes }) => sum + bytes, 0);
    PerfCounters.inc('labQueueWaitMs', Math.max(0, performance.now() - job.since - readMs - buildMs));
    PerfCounters.inc('labCacheReadMs', readMs);
    if (hit) PerfCounters.inc('labCacheHits');
    else {
      PerfCounters.inc('labBuilds');
      PerfCounters.inc('labBuildMs', buildMs);
    }
    this.#settle(job, 'resolve', meshes);
  }

  #settle(job, how, value) {
    this.#jobs.delete(job.key);
    for (const waiter of [...job.waiting]) waiter[how](value);
  }

  /** A thread is gone. What it owed goes back to the queue: nobody asked for less because it died. */
  #bury(lane, message) {
    if (!this.#lanes.includes(lane)) return;
    this.#lanes.splice(this.#lanes.indexOf(lane), 1);
    lane.worker.terminate?.();
    for (const job of lane.jobs.values()) this.#queue.push(job);
    this.#deaths += 1;
    if (this.#deaths >= DEATHS) this.#degrade(message);
    else console.warn(`${message} Another takes its place.`);
    this.#dispatch();
  }

  #degrade(message, error) {
    console.warn(`${message} Meshes are built on the main thread from now on.`, ...(error ? [error] : []));
    this.#degraded = true;
    for (const { worker, jobs } of this.#lanes.splice(0)) {
      worker.terminate?.();
      for (const job of jobs.values()) this.#queue.push(job);
    }
  }

  async #buildHere() {
    while (this.#queue.length > 0) {
      const job = this.#queue.shift();
      try {
        this.#deliver(job, await runLabJob(job.order));
      } catch (error) {
        this.#settle(job, 'reject', error);
      }
      // One job a turn, so that a frame can be drawn between two.
      await new Promise((resolve) => { setTimeout(resolve); });
    }
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const { worker } of this.#lanes.splice(0)) worker.terminate?.();
    this.#queue.clear();
    for (const job of [...this.#jobs.values()]) this.#settle(job, 'reject', new LabError('disposed', job.order.lab, 'The lab builder was disposed.'));
  }
}

/** @type {typeof import('./contract.d.ts').createLabBuilder} */
export const createLabBuilder = (options) => new LabBuilder(options);
