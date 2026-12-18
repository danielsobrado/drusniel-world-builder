const KEY = 'drusniel.worldSim.slain.v1';

/**
 * The World Simulator's people whom the player has slain, by their ids. They stay dead, also after a reload, and the
 * simulator is told of them once (WorldSimulatorClient). Kept in the browser, or for the session where it keeps nothing.
 */
export class SlainPeople {
  /** By id: `{ told, witnesses, trace }`. */
  #slain = new Map();

  constructor(storage = globalThis.localStorage ?? null) {
    this.storage = storage;
    try { this.#slain = new Map(Object.entries(JSON.parse(storage?.getItem(KEY) ?? '{}') ?? {}).map(([id, deed]) => [id, typeof deed === 'boolean' ? { told: deed } : deed])); } catch { /* begins empty */ }
  }

  #keep() {
    try { this.storage?.setItem(KEY, JSON.stringify(Object.fromEntries(this.#slain))); } catch { /* kept for the session */ }
  }

  has(id) { return this.#slain.has(id); }

  /** @param {string} id @param {{ witnesses?: string[], trace?: number }} [evidence] what could lay it to the player */
  add(id, { witnesses = [], trace = 0 } = {}) {
    if (this.has(id)) return;
    this.#slain.set(id, { told: false, witnesses, trace });
    this.#keep();
  }

  /** Those the simulator does not know of yet. */
  get untold() { return [...this.#slain].filter(([, { told }]) => !told).map(([id]) => id); }

  /** @param {string[]} ids @param {boolean} [told] false: the simulator has begun anew and knows nothing of them */
  tell(ids, told = true) {
    for (const id of ids) if (this.has(id)) this.#slain.get(id).told = told;
    this.#keep();
  }

  get all() { return [...this.#slain.keys()]; }

  /** What could lay these killings to the player, for the simulator. */
  evidence(ids) {
    return ids.filter((id) => this.has(id)).map((id) => {
      const { witnesses = [], trace = 0 } = this.#slain.get(id);
      return { person: id, witnesses, trace };
    });
  }
}
