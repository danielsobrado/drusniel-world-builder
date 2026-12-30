import { createLabBuilder } from '../../../../labs/createLabBuilder.js';
import { buildingEntry, buildingRecipe } from '../SettlementBuildingCatalog.js';
import { isStoneKind } from '../SettlementStones.js';

const LEVELS = Object.freeze(['near', 'far']);
/** Faults of one design, which our own generator can still make. */
const REFUSALS = new Set(['invalid_recipe', 'generation_failed']);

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
  #houses;
  #refused = false;

  /**
   * @param {object} options
   * @param {ReturnType<typeof createLabBuilder>} [options.builder] belongs to whoever gives it
   * @param {'library' | 'workshop'} [options.townHouses] who makes the houses (config/labs.yaml)
   */
  constructor({ builder = null, workerFactory, townHouses = 'workshop' } = {}) {
    this.#houses = townHouses;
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

  async #meshes(style, kind, variant, architecture, request) {
    if (this.#houses === 'library' && !isStoneKind(kind) && buildingEntry(kind, variant).archetype === 'house') {
      try {
        return await this.#builder.build('houses', buildingRecipe(style, kind, variant, { architecture }), request);
      } catch (error) {
        if (!REFUSALS.has(error.code)) throw error;
        if (!this.#refused) console.warn(`The House Lab could not make ${kind} ${variant}; our own generator does.`, error);
        this.#refused = true;
      }
    }
    return this.#builder.build('workshop', { style, kind, variant, architecture }, request);
  }

  /** Resolves to the mesh data of one pooled variant (see SettlementMeshData). The nearest, by `priority`, is built first. */
  async build(style, kind, variant, architecture = null, { priority = 0 } = {}) {
    if (!this.available) throw new Error('Settlement mesh workers are unavailable.');
    this.#inFlight += 1;
    try {
      const meshes = await this.#meshes(style, kind, variant, architecture, { levels: LEVELS, priority });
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
