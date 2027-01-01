import { planTownBodies } from './planTownBodies.js';

/** Metres past which nobody is drawn; residents are let go sooner than that. */
const GONE = 400;

/**
 * `@drusniel/procedural-npc` with one builder for everybody it draws, in the streets and in the places below, so that
 * bodies kept for the next visit serve both. Nothing is loaded before `ready` or `opened` is asked.
 */
export class BodyShop {
  #opening = null;
  #builder = null;

  /**
   * @param {object} options
   * @param {object} options.settings `libraryPeople` in config/exploration.yaml
   * @param {import('../Wardrobe.js').Wardrobe} options.wardrobe
   * @param {import('three/webgpu').WebGPURenderer} options.renderer
   * @param {() => Promise<object>} [options.open] gives what `npcLibrary.js` exports
   */
  constructor({ settings, wardrobe, renderer, open = () => import('./npcLibrary.js') }) {
    Object.assign(this, { settings, wardrobe, renderer, open, disposed: false });
    /** What the library exports once it is there, false where it cannot be had. */
    this.library = null;
  }

  /** Waits until it is known who can be drawn. */
  opened() {
    this.#opening ??= Promise.resolve().then(this.open).then((library) => { this.library = library; }).catch((error) => {
      console.warn('The people library could not be loaded; nobody will be seen.', error);
      this.library = false;
    });
    return this.#opening;
  }

  /** The same without waiting. */
  ready() {
    void this.opened();
    return this.library !== null;
  }

  /** Records of a place with a body for everybody (`planTownBodies`), or nobody where there is no library. `key` changes with who lives there. */
  cast(records, { key, culture }) {
    if (!this.library) return [];
    const { anatomy, realismRaces, tools, bodies } = this.settings;
    return planTownBodies(records, { key, culture, anatomy, realismRaces, tools, bodies, wardrobe: this.wardrobe, library: this.library });
  }

  get builder() {
    // Bodies it keeps are shared. A crowd only uploads them, and frees no more than its own copy on the graphics card.
    return this.#builder ??= this.library.createBuilder({ cacheBytes: (this.settings.cacheMiB ?? 0) * 2 ** 20 });
  }

  /** The people of a plan from `cast` as a crowd. `options` are the crowd's own. */
  async build(plan, options = {}) {
    const { createNpcCrowd, normalizeNpcRecipe, resolveNpc } = this.library, { materialMode, simplerMeters: simpler, pictureMeters: flat } = this.settings;
    const looks = await Promise.all(plan.bodies.map((recipe) => this.builder.look(recipe)));
    if (this.disposed) throw new Error('The people library was closed.');
    const palettes = plan.people.map((recipe) => resolveNpc(normalizeNpcRecipe(recipe)));
    const crowd = createNpcCrowd(looks, { materialMode, materialOwner: this.renderer, copies: plan.people.length, palettes, simpler, flat, gone: GONE, ...options });
    return { crowd, looks, bodies: plan.bodies, palettes };
  }

  dispose() {
    this.disposed = true;
    this.#builder?.dispose();
  }
}
