export const TOWN_NEEDS_SCHEMA = 'drusniel-world-sim-town-needs';

/**
 * What the World Simulator says each underground town has to hold: its dwellings and
 * businesses. Loaded once, the first time anyone goes down into a town.
 */
export class TownNeeds {
  #towns = null;

  /** @param {{ url: string, fetch?: typeof fetch }} options */
  constructor({ url, fetch = (...args) => globalThis.fetch(...args) }) {
    this.url = url;
    this.fetch = fetch;
  }

  async #load() {
    const response = await this.fetch(this.url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { schema, version, towns } = await response.json();
    if (schema !== TOWN_NEEDS_SCHEMA || version !== 1) throw new Error(`unsupported ${schema} v${version}`);
    return towns;
  }

  /**
   * A town's needs, or null where the export does not cover it. The name is checked because
   * ids only mean the same town on the map the export was made from.
   */
  async of({ id, name }) {
    this.#towns ??= this.#load();
    try {
      const town = (await this.#towns)[id];
      return town?.name === name ? town : null;
    } catch (error) {
      console.warn('Town needs are unavailable; the city is laid out for a typical town.', error);
      this.#towns = null;
      return null;
    }
  }
}
