import { PeopleParts } from './PeopleParts.js';
import { Wardrobe } from './Wardrobe.js';

/** The stand-in people as one thing to ask for: nothing is fetched before somebody needs them, and then once. */
export class PeopleLibrary {
  #loading = null;

  /** @param {{ config: object, urlOf: (path: string) => string, load?: typeof fetch }} options `config` from config/mock-people.yaml */
  constructor({ config, urlOf, load }) {
    this.wardrobe = new Wardrobe(config);
    this.url = urlOf(config.assets);
    this.load = load;
  }

  /** @returns {Promise<?{ parts: PeopleParts, wardrobe: Wardrobe }>} null when they cannot be had: a place is then empty, not shut */
  async open() {
    this.#loading ??= PeopleParts.load(this.url, this.load);
    try {
      return { parts: await this.#loading, wardrobe: this.wardrobe };
    } catch (error) {
      console.warn('The people could not be loaded; nobody will be seen.', error);
      this.#loading = null;
      return null;
    }
  }
}
