const MEMORY_KEY = 'drusniel.worldSim.met.v1';

/**
 * Who the player has met among the World Simulator's people: a runtime memory kept in
 * the browser, keyed by the simulator's person id, so it survives reloads and new
 * exports of the same scenario. Storage can be unavailable (private mode); then it lasts
 * the session. The simulator is told of each first meeting once (WorldSimulatorClient).
 */
export class ResidentMemory {
  constructor(storage = globalThis.localStorage ?? null) {
    this.storage = storage;
    try { this.met = JSON.parse(storage?.getItem(MEMORY_KEY) ?? '{}') ?? {}; } catch { this.met = {}; }
  }
  #keep() {
    try { this.storage?.setItem(MEMORY_KEY, JSON.stringify(this.met)); } catch { /* kept for the session */ }
  }
  get(personId) { return this.met[personId] ?? null; }
  /** Records a meeting; returns how it stood before (null at a first meeting). */
  remember(personId, when = new Date().toISOString()) {
    const before = this.met[personId] ?? null;
    this.met[personId] = { ...before, first: before?.first ?? when, last: when, times: (before?.times ?? 0) + 1 };
    this.#keep();
    return before;
  }
  get all() { return Object.keys(this.met); }
  /** Those the simulator does not know of yet. */
  get untold() { return this.all.filter((id) => !this.met[id].told); }
  /** @param {string[]} ids @param {boolean} [told] false: the simulator has begun anew and knows nothing of them */
  tell(ids, told = true) {
    for (const id of ids) if (this.met[id]) this.met[id].told = told;
    this.#keep();
  }
}
