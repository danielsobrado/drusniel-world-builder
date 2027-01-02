/** Seconds without another find after which the player is told. */
const PAUSE = 1.1;

/** What mining yields, in whole units into the inventory; what is less than one is kept for the next. */
export class MinedGoods {
  #shares = new Map();
  #told = new Map();
  #quiet = 0;

  /** @param {{ items: Record<string, string>, worth?: number, store: object, notify: (notice: object) => void }} parts `items` by material */
  constructor({ items, worth = 1, store, notify }) { Object.assign(this, { items, worth, store, notify }); }

  /** @param {Record<string, number>} units by material */
  add(units) {
    for (const [material, amount] of Object.entries(units)) {
      const itemKey = this.items[material];
      if (!itemKey || !(amount > 0)) continue;
      const share = (this.#shares.get(itemKey) ?? 0) + amount * this.worth, count = Math.floor(share + 1e-6);
      this.#shares.set(itemKey, share - count);
      if (!count) continue;
      const result = this.store.addItem(itemKey, count);
      const taken = result.ok ? count - (result.rejected ?? 0) : 0;
      if (taken < count) this.full = true;
      if (taken) this.#told.set(itemKey, (this.#told.get(itemKey) ?? 0) + taken);
      this.#quiet = 0;
    }
  }

  update(seconds) {
    if (!this.#told.size && !this.full) return;
    this.#quiet += seconds;
    if (this.#quiet < PAUSE) return;
    const found = [...this.#told].map(([itemKey, count]) => `${count} ${this.store.catalog.require(itemKey).label}`).join(', ');
    this.notify({ kind: 'system', eyebrow: found ? 'Mined' : '', title: found || 'Your bag is full', subtitle: found && this.full ? 'Your bag is full' : '' });
    this.#told.clear();
    this.full = false;
  }
}
