import { PerfCounters } from '../../performance/qa/PerfCounters.js';

/** Points a worker takes at a time: small enough that none is left working alone at the end. */
const POINTS_PER_JOB = 4096;
const MOST_WORKERS = 4;

const workersFor = (cores) => Math.max(1, Math.min(MOST_WORKERS, Math.floor(cores / 2)));

/**
 * Gathers bounced light on background threads. Every point is worked out on its own, so the
 * answer is the one `gatherBounceLightSteps` gives by itself, sooner and without holding up
 * the page.
 *
 * `gather` answers false when the workers could not do it; the caller then does the work.
 */
export class BouncePool {
  #lanes = [];
  #queue = [];
  #fields = new Map();
  #failed = false;

  constructor({
    size = workersFor(globalThis.navigator?.hardwareConcurrency ?? 4),
    workerFactory = () => new Worker(new URL('./locationBounce.worker.js', import.meta.url), { type: 'module' }),
  } = {}) {
    try {
      for (let index = 0; index < size; index += 1) {
        const lane = { worker: workerFactory(), job: null, fields: new Set() };
        this.#lanes.push(lane);
        lane.worker.addEventListener('message', ({ data }) => this.#answered(lane, data));
        for (const kind of ['error', 'messageerror']) lane.worker.addEventListener(kind, (event) => {
          event.preventDefault?.();
          this.#fail(event.message);
        });
      }
    } catch (error) {
      this.#fail(error);
    }
  }

  /**
   * Adds the bounce of `field` to `target.light` and `target.dir`.
   *
   * @param {object} field from `createBounceFieldSteps`
   * @param {object} target see `gatherBounceLight`
   * @returns {Promise<boolean>} whether it was done; if not, the target is untouched
   */
  async gather(field, { positions, normals, light, dir, shade, shadeSize, strength, wrap }) {
    if (this.#failed) return false;
    if (!this.#fields.has(field)) this.#fields.set(field, this.#fields.size);
    const count = positions.length / 3, jobs = [];
    for (let from = 0; from < count; from += POINTS_PER_JOB) {
      const to = Math.min(count, from + POINTS_PER_JOB), part = (array, size) => array.slice(from * size, to * size);
      jobs.push(new Promise((resolve) => this.#queue.push({
        field, from, resolve,
        input: { positions: part(positions, 3), normals: part(normals, 3), light: part(light, 3), dir: part(dir, 3), shade: part(shade, shadeSize), shadeSize, strength, wrap },
      })));
    }
    this.#dispatch();
    const parts = await Promise.all(jobs);
    if (parts.includes(null)) return false;
    for (const { from, result } of parts) {
      light.set(result.light, from * 3);
      dir.set(result.dir, from * 3);
    }
    PerfCounters.inc('locationLighting.workerGathers');
    return true;
  }

  dispose() {
    this.#failed = true;
    for (const { worker } of this.#lanes) worker.terminate();
    for (const job of [...this.#lanes.map((lane) => lane.job), ...this.#queue]) job?.resolve(null);
    this.#lanes.length = this.#queue.length = 0;
    this.#fields.clear();
  }

  #dispatch() {
    try {
      for (const lane of this.#lanes) {
        if (lane.job || this.#queue.length === 0) continue;
        const job = lane.job = this.#queue.shift(), id = this.#fields.get(job.field);
        if (!lane.fields.has(id)) {
          const { surfels, ...field } = job.field;
          lane.worker.postMessage({ field: { ...field, grid: outline(field.grid), air: { cells: field.air.cells } }, id });
          lane.fields.add(id);
        }
        lane.worker.postMessage({ id, input: job.input });
      }
    } catch (error) {
      this.#fail(error);
    }
  }

  #answered(lane, { light, dir, error }) {
    const { job } = lane;
    if (!job) return;
    if (error || light?.length !== job.input.light.length || dir?.length !== job.input.dir.length) {
      this.#fail(error ?? 'invalid result');
      return;
    }
    lane.job = null;
    job.resolve({ from: job.from, result: { light, dir } });
    this.#dispatch();
  }

  #fail(reason) {
    if (this.#failed) return;
    PerfCounters.inc('locationLighting.workerFallbacks');
    console.warn('Location bounce workers unavailable; gathering on the page.', reason);
    this.dispose();
  }
}

/** The grid without its volume, which a gather never reads. */
function outline({ min, voxel, open, nx, ny, nz, sy, sz }) {
  return { min, voxel, open, nx, ny, nz, sy, sz };
}
