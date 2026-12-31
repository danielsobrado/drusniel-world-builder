import { paneLayout } from './SettlementPaneLayout.js';
import { finish, town } from '../../../../config/VisualFinish.js';
import { createLabBuilder } from '../../../../labs/createLabBuilder.js';
import { buildingEntry, buildingRecipe } from '../SettlementBuildingCatalog.js';
import { isStoneKind, SETTLEMENT_STONES } from '../SettlementStones.js';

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
  #rockPacks;
  #refused = new Set();

  /**
   * @param {object} options
   * @param {ReturnType<typeof createLabBuilder>} [options.builder] belongs to whoever gives it
   * @param {'library' | 'workshop'} [options.townHouses] who makes the houses (config/labs.yaml)
   * @param {boolean} [options.rockPacks] whether large rocks are rock packs (config/labs.yaml)
   */
  constructor({ builder = null, workerFactory, townHouses = 'workshop', rockPacks = false } = {}) {
    this.#houses = townHouses;
    this.#rockPacks = rockPacks;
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

  /** What the labs make of a variant, or null where our own generator's is wanted. */
  #offer(style, kind, variant, architecture) {
    if (isStoneKind(kind)) return this.#rockPacks && SETTLEMENT_STONES[kind].packs ? ['workshop', { style, kind, variant, architecture, rockPacks: true }] : null;
    const wanted = this.#houses === 'library' && buildingEntry(kind, variant).archetype === 'house';
    return wanted ? ['houses', buildingRecipe(style, kind, variant, { architecture, detail: finish.envelope ? town.detail : town.controlDetail })] : null;
  }

  async #meshes(style, kind, variant, architecture, request) {
    const offer = this.#offer(style, kind, variant, architecture);
    if (offer) {
      try {
        if (offer[0] === 'houses' && finish.panes) {
          const windows = paneLayout(style.key, kind, variant);
          if (windows.length) {
            // Options are part of both the in-flight and persistent mesh keys.
            const panes = { version: 1, windows, kind, seed: offer[1].seed };
            return await this.#builder.build(...offer, { ...request, options: { panes } });
          }
        }
        return await this.#builder.build(...offer, request);
      } catch (error) {
        if (!REFUSALS.has(error.code)) throw error;
        if (!this.#refused.has(offer[0])) console.warn(`The lab could not make ${kind} ${variant}; our own generator does.`, error);
        this.#refused.add(offer[0]);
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
