/** Seconds between two looks round for rocks with ore. */
const LOOK_EVERY = 0.6;

/** Shows the veins in the nearest rocks that bear ore, one more rock a frame at most. */
export class OreSeams {
  #shown = new Map();
  #wanted = [];
  #wait = 0;

  /** @param {{ near: number, most: number }} settings */
  constructor({ rubble, targets, settings }) { Object.assign(this, { rubble, targets, settings }); }

  /** @param {{ x: number, z: number }} player canonical @param {boolean} idle whether there is time to shape one more rock */
  update(seconds, { x, z }, idle) {
    this.#wait -= seconds;
    if (this.#wait <= 0) {
      this.#wait = LOOK_EVERY;
      this.#wanted = this.targets.near(x, z, this.settings.near).filter(({ material }) => material.ore).slice(0, this.settings.most);
      const ids = new Set(this.#wanted.map(({ id }) => id));
      for (const [id, rock] of this.#shown) if (!ids.has(id)) { this.rubble.close(rock); this.#shown.delete(id); }
    }
    if (!idle) return;
    const next = this.#wanted.find(({ id }) => !this.#shown.has(id));
    if (next) this.#shown.set(next.id, this.rubble.open(next));
  }
}
