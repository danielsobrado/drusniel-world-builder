import * as THREE from 'three/webgpu';
import { planTownBodies } from './planTownBodies.js';

/** Metres past which nobody is drawn; residents are let go sooner than that. */
const GONE = 400;
/** What people do where they stand, by the gesture of their trade. There is no anvil in the street. */
const AT_WORK = Object.freeze({ tend: 'tend', pray: 'pray', watch: 'guard' });

/**
 * The trial of `@drusniel/procedural-npc` for the residents of a few towns (`libraryPeople` in config/exploration.yaml),
 * in place of the stand-ins that `TownCrowd` draws. `NpcSystem` moves them. Nothing is loaded before the first of those
 * towns is near, and a town's bodies are let go with its people.
 */
export class MadePeople {
  #towns = new Map();
  #library = undefined;
  #builder = null;

  /**
   * @param {object} options
   * @param {{ towns: string[], bodies: number, simplerMeters: number, pictureMeters: number }} options.settings
   * @param {import('../Wardrobe.js').Wardrobe} options.wardrobe
   * @param {THREE.WebGPURenderer} options.renderer
   * @param {(mesh: THREE.Object3D) => void} [options.onInstalled]
   * @param {() => Promise<object>} [options.open] gives what `npcLibrary.js` exports
   */
  constructor({ settings, wardrobe, renderer, onInstalled = () => {}, open = () => import('./npcLibrary.js') }) {
    Object.assign(this, { settings, wardrobe, renderer, onInstalled, open });
    this.group = new THREE.Group();
    this.group.name = 'made-people';
    this.disposed = false;
  }

  /** Whether a town takes part in the trial. */
  covers({ name, outpost }) {
    return !outpost && this.settings.towns.includes(name);
  }

  /** Whether it is known by now who can be drawn; asks for the library the first time. */
  ready() {
    if (this.#library === undefined) {
      this.#library = null;
      this.open().then((library) => { this.#library = library; }).catch((error) => {
        console.warn('The people library could not be loaded; the stand-ins stay.', error);
        this.#library = false;
      });
    }
    return this.#library !== null;
  }

  /** Records of a town, those the library can draw marked as its own. `key` changes with who lives there. */
  cast(records, { key, culture }) {
    if (!this.#library) return records;
    return planTownBodies(records, { key, culture, bodies: this.settings.bodies, wardrobe: this.wardrobe, library: this.#library });
  }

  /** What is needed to draw somebody whom `cast` has marked: the people of their town. */
  async load({ kind, made: { plan } }) {
    if (!this.#towns.has(kind)) {
      const task = this.#build(plan);
      this.#towns.set(kind, task);
      task.catch(() => { if (this.#towns.get(kind) === task) this.#towns.delete(kind); });
    }
    return { standIn: await this.#towns.get(kind), drawnBy: this };
  }

  async #build(plan) {
    const { createBuilder, createNpcCrowd, normalizeNpcRecipe, resolveNpc } = this.#library;
    this.#builder ??= createBuilder();
    const looks = await Promise.all(plan.bodies.map((recipe) => this.#builder.look(recipe)));
    if (this.disposed ) throw new Error('The people library was closed.');
    const { simplerMeters: simpler, pictureMeters: flat } = this.settings;
    const crowd = createNpcCrowd(looks, { copies: plan.people.length, palettes: plan.people.map((recipe) => resolveNpc(normalizeNpcRecipe(recipe))), simpler, flat, gone: GONE });
    this.group.add(crowd);
    this.onInstalled(crowd);
    // Until they are painted, and if they cannot be, everybody keeps a body.
    crowd.paint(this.renderer).catch((error) => { if (crowd.parent) console.warn('The people cannot be drawn as pictures.', error); });
    return { crowd, looks };
  }

  /** Somebody of a town, for `move` and `remove`. */
  add({ made: { body, colours, gesture }, seed }, { standIn: { crowd, looks } }) {
    const figure = crowd.join(body, colours + 1, seed % 997 / 997), work = AT_WORK[gesture];
    return { figure, crowd, height: looks[body].dna.body.height, still: figure.motion.clips.includes(work) ? work : 'idle' };
  }

  remove({ figure, crowd }) {
    crowd.leave(figure);
  }

  /** @param {object} walker from `add` @param {{ position: object, yaw: number }} at @param {number} walked metres since the last call @param {number} seconds */
  move({ figure, still }, { position: { x, y, z }, yaw }, walked, seconds) {
    Object.assign(figure, { x, y, z, yaw });
    if (walked > 0 && seconds > 0) {
      figure.speed = walked / seconds;
      figure.play('walk');
    } else figure.play(still);
  }

  /** Once a frame, after everybody has moved. */
  update(seconds, camera) {
    for (const crowd of this.group.children) crowd.update(seconds, camera);
  }

  /** Lets go of the towns none of `records` lives in. Their people have to be removed before. */
  retain(records) {
    const kinds = new Set([...records].map(({ kind }) => kind));
    for (const [kind, task] of this.#towns) {
      if (kinds.has(kind)) continue;
      this.#towns.delete(kind);
      task.then(({ crowd }) => crowd.dispose()).catch(() => {});
    }
  }

  dispose() {
    this.disposed = true;
    this.retain([]);
    this.#builder?.dispose();
    this.group.removeFromParent();
  }
}
