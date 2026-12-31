import { frame } from '../../../../config/FrameArchitecture.js';
import { GeometryWindow } from './TownDemand.js';
import { serializeCanonicalRecipe } from '../../../../cache/DerivedCacheKey.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { paneLayout } from './SettlementPaneLayout.js';
import { finish, town } from '../../../../config/VisualFinish.js';
import { createLabBuilder } from '../../../../labs/createLabBuilder.js';
import { CASTLE_ARCHETYPES } from '../../../../labs/castleArchetypes.js';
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
  #castles;
  #rockPacks;
  #refused = new Set();
  #window = new GeometryWindow();
  #epoch = 0;

  clearGeometry() {
    this.#epoch++;
    this.#window.clear();
  }

  canSplit(kind, variant) {
    return frame.townTiers && this.available && !isStoneKind(kind) && this.#labOf(kind, variant) !== null;
  }

  /** Which lab builds a building, or null where our own generator does. */
  #labOf(kind, variant) {
    if (this.#houses !== 'library' && this.#castles !== 'library') return null;
    const { archetype } = buildingEntry(kind, variant);
    if (archetype === 'house') return this.#houses === 'library' ? 'houses' : null;
    return this.#castles === 'library' && CASTLE_ARCHETYPES.has(archetype) ? 'castles' : null;
  }

  async #building(offer, request) {
    if (frame.streetCull || frame.townTiers) {
      request = { ...request, options: { ...request.options, streetCull: frame.streetCull, independentTiers: frame.townTiers } };
    }
    if (!frame.townTiers) return this.#builder.build(...offer, request);
    const epoch = this.#epoch;
    const key = serializeCanonicalRecipe([offer[1], request.options?.panes ?? null]);
    const result = new Map(), missing = [];
    for (const level of request.levels) {
      const mesh = this.#window.get(level + key);
      if (mesh) {
        result.set(level, mesh);
        PerfCounters.inc('townGeometryWarmHits');
      } else missing.push(level);
    }
    if (missing.length) {
      const started = performance.now();
      const meshes = await this.#builder.build(...offer, { ...request, levels: missing });
      PerfCounters.inc('townTierWaitMs', performance.now() - started);
      for (const mesh of meshes) {
        result.set(mesh.level, mesh);
        if (epoch === this.#epoch) this.#window.put(mesh.level + key, mesh, mesh.bytes);
      }
    }
    PerfCounters.set('townGeometryWarmBytes', this.#window.bytes);
    const near = result.get('near'), far = result.get('far');
    if (near && far && offer[0] === 'houses') {
      const houseLod = { accepted: true, nearTriangles: near.triangles, farTriangles: far.triangles };
      result.set('near', { ...near, meta: { ...near.meta, houseLod } });
    }
    return request.levels.map(level => result.get(level)).filter(Boolean);
  }

  /**
   * @param {object} options
   * @param {ReturnType<typeof createLabBuilder>} [options.builder] belongs to whoever gives it
   * @param {'library' | 'workshop'} [options.townHouses] who makes the houses (config/labs.yaml)
   * @param {'library' | 'workshop'} [options.townCastles] who makes the walls, towers, gates, keeps and halls
   * @param {boolean} [options.rockPacks] whether large rocks are rock packs (config/labs.yaml)
   */
  constructor({ builder = null, workerFactory, townHouses = 'workshop', townCastles = 'workshop', rockPacks = false } = {}) {
    this.#houses = townHouses;
    this.#castles = townCastles;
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
    const lab = this.#labOf(kind, variant);
    if (lab === 'castles') return [lab, buildingRecipe(style, kind, variant)];
    return lab && [lab, buildingRecipe(style, kind, variant, { architecture, detail: finish.envelope ? town.detail : town.controlDetail })];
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
            return await this.#building(offer, { ...request, options: { panes } });
          }
        }
        if (offer[0] !== 'workshop') return await this.#building(offer, request);
        return await this.#builder.build(...offer, request);
      } catch (error) {
        if (!REFUSALS.has(error.code)) throw error;
        if (!this.#refused.has(offer[0])) console.warn(`The lab could not make ${kind} ${variant}; our own generator does.`, error);
        this.#refused.add(offer[0]);
      }
    }
    return this.#builder.build('workshop', { style, kind, variant, architecture }, { ...request, levels: LEVELS });
  }

  /** Resolves to the mesh data of one pooled variant (see SettlementMeshData). The nearest, by `priority`, is built first. */
  async build(style, kind, variant, architecture = null, { priority = 0, tier = null } = {}) {
    if (!this.available) throw new Error('Settlement mesh workers are unavailable.');
    this.#inFlight += 1;
    try {
      const meshes = await this.#meshes(style, kind, variant, architecture, { levels: tier ? [tier] : LEVELS, priority });
      const near = meshes.find(({ level }) => level === 'near'), far = meshes.find(({ level }) => level === 'far');
      if (!near && !far) throw new Error('Settlement builder returned no tier.');
      const data = { ...near?.meta, near: near?.parts ?? [], far: far?.parts ?? null };
      if (tier === 'near') data.far = null;
      return data;
    } finally {
      this.#inFlight -= 1;
    }
  }

  dispose() {
    this.clearGeometry();
    if (this.#own) this.#builder.dispose();
  }
}
