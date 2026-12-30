import { createLabBuilder } from '../../../../labs/createLabBuilder.js';

const LEVELS = Object.freeze(['near', 'far']);

/**
 * Generates settlement meshes off the main thread, on the threads that all labs share.
 *
 * Where there are none, or once they have died twice, `available` goes false and the pool generates synchronously
 * instead: slower frames, same town. What was asked for before is still answered.
 */
export class SettlementMeshWorkerClient {
  #builder;
  #own;
  #inFlight = 0;

  /** @param {{ builder?: ReturnType<typeof createLabBuilder>, workerFactory?: () => Worker }} options `builder` belongs to whoever gives it */
  constructor({ builder = null, workerFactory } = {}) {
    this.#own = !builder;
    this.#builder = builder ?? createLabBuilder({ workerFactory });
  }

  get available() {
    return !this.#builder.state.degraded;
  }

  get inFlight() {
    return this.#inFlight;
  }

  /** Variants the threads can be asked for at once: enough to keep them busy, few enough to stay re-prioritisable. */
  get capacity() {
    return this.#builder.capacity;
  }

  /** Resolves to the mesh data of one pooled variant (see SettlementMeshData). The nearest, by `priority`, is built first. */
  async build(style, kind, variant, architecture = null, { priority = 0 } = {}) {
    if (!this.available) throw new Error('Settlement mesh workers are unavailable.');
    this.#inFlight += 1;
    try {
      const meshes = await this.#builder.build('workshop', { style, kind, variant, architecture }, { levels: LEVELS, priority });
      const near = meshes.find(({ level }) => level === 'near'), far = meshes.find(({ level }) => level === 'far');
      return { ...near.meta, near: near.parts, far: far?.parts ?? null };
    } finally {
      this.#inFlight -= 1;
    }
  }

  dispose() {
    if (this.#own) this.#builder.dispose();
  }
}
