const KEY = 'drusniel.minedRocks.v1.';
/** About 100 KB of storage; the rocks mined longest ago are whole again after so many. */
const MOST = 4000;

/**
 * Rocks that the player has broken, by the id of their placement, kept in the browser for each world. Who places rocks
 * leaves these out, in what is drawn and in what is solid.
 */
export class MinedRocks {
  #world = null;
  #broken = new Map();
  #listeners = new Set();
  #revisions = new Map();

  /** Grows with every rock that comes or goes anywhere. */
  revision = 0;

  constructor(storage = globalThis.localStorage ?? null) { this.storage = storage; }

  /** @param {string} world names the world whose rocks these are */
  enter(world) {
    if (world === this.#world) return;
    this.#world = world;
    const before = [...this.#broken.entries()];
    try { this.#broken = new Map(JSON.parse(this.storage?.getItem(KEY + world) ?? '[]')); } catch { this.#broken = new Map(); }
    for (const [id, chunk] of [...before, ...this.#broken]) this.#changed(id, chunk);
  }

  has(id) { return this.#broken.has(id); }

  /** Grows with every rock that comes or goes in a chunk; `chunk` is `x:z`. */
  revisionOf(chunk) { return this.#revisions.get(chunk) ?? 0; }

  /** A rock that mining drew itself for a while is the view's again. */
  redraw(id, chunk) { this.#changed(id, chunk); }

  /** The rock is broken and stays gone. */
  add(id, chunk) {
    if (this.#broken.has(id)) return;
    this.#broken.set(id, chunk);
    while (this.#broken.size > MOST) this.#broken.delete(this.#broken.keys().next().value);
    try { this.storage?.setItem(KEY + this.#world, JSON.stringify([...this.#broken])); } catch { /* kept for the session */ }
    this.#changed(id, chunk);
  }

  /** @param {(id: string, chunk: string) => void} listener @returns {() => void} */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(id, chunk) {
    this.revision += 1;
    this.#revisions.set(chunk, this.revisionOf(chunk) + 1);
    for (const listener of this.#listeners) listener(id, chunk);
  }
}

/** Those of the world that is open. */
export const minedRocks = new MinedRocks();
