const KEY = 'drusniel.worldSim.slain.v1';

/**
 * The World Simulator's people whom the player has slain, by their ids. They stay dead, also after a reload, and the
 * simulator is told of them once (WorldSimulatorClient). Kept in the browser, or for the session where it keeps nothing.
 */
export class SlainPeople {
  #told = new Map();

  constructor(storage = globalThis.localStorage ?? null) {
    this.storage = storage;
    try { this.#told = new Map(Object.entries(JSON.parse(storage?.getItem(KEY) ?? '{}') ?? {})); } catch { /* begins empty */ }
  }

  #keep() {
    try { this.storage?.setItem(KEY, JSON.stringify(Object.fromEntries(this.#told))); } catch { /* kept for the session */ }
  }

  has(id) { return this.#told.has(id); }

  add(id) {
    if (this.has(id)) return;
    this.#told.set(id, false);
    this.#keep();
  }

  /** Those the simulator does not know of yet. */
  get untold() { return [...this.#told].filter(([, told]) => !told).map(([id]) => id); }

  /** @param {string[]} ids @param {boolean} [told] false: the simulator has begun anew and knows nothing of them */
  tell(ids, told = true) {
    for (const id of ids) if (this.has(id)) this.#told.set(id, told);
    this.#keep();
  }

  get all() { return [...this.#told.keys()]; }
}
