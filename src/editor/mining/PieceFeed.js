/** Milliseconds of a frame for pieces that are not needed yet. */
const SLICE_MS = 2;

/** The pieces and cracks of one solid: worked out on the lab's thread, and their meshes made a few at a time. */
export class PieceFeed {
  shards = null;
  failed = false;
  #built = [];
  #cracks = null;
  #lines = null;
  #asking = false;
  #next = null;

  constructor({ lab, builder, solid }) { Object.assign(this, { lab, builder, solid }); }

  /** Cracks for the damage so far. The pieces stay those of the first blow. */
  ask(damage) {
    if (this.#asking) { this.#next = damage; return; }
    this.#asking = true;
    this.builder.break(this.solid, damage).then(({ shards, cracks }) => {
      this.shards ??= shards;
      this.#lines ??= cracks;
      this.#cracks = cracks;
    }, (error) => {
      if (!this.disposed) console.warn('A rock would not break.', error);
      this.failed = true;
    }).finally(() => {
      this.#asking = false;
      const next = this.#next;
      this.#next = null;
      if (next && !this.disposed) this.ask(next);
    });
  }

  advance(slice = SLICE_MS) {
    const started = performance.now();
    while (this.shards && this.#built.length < this.shards.length && performance.now() - started < slice) {
      const shard = this.shards[this.#built.length];
      this.#built.push(this.lab.createMinedGeometry(shard, { cracks: this.lab.rimCracks(shard, this.#lines) }));
    }
  }

  get done() { return this.shards !== null && this.#built.length === this.shards.length; }

  takeCracks() {
    const cracks = this.#cracks;
    this.#cracks = null;
    return cracks;
  }

  /** The mesh of a piece, which is the caller's from here on. */
  take(shard) {
    this.advance(Infinity);
    const index = this.shards.indexOf(shard), geometry = this.#built[index];
    this.#built[index] = null;
    return geometry;
  }

  dispose() {
    this.disposed = true;
    for (const geometry of this.#built) geometry?.dispose();
    this.#built = [];
  }
}
