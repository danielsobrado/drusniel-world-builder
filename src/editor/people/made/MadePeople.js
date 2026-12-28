import * as THREE from 'three/webgpu';
import { planTownBodies } from './planTownBodies.js';

/** Metres past which nobody is drawn; residents are let go sooner than that. */
const GONE = 400;
/** What people do where they stand, by the gesture of their trade. There is no anvil in the street. */
const AT_WORK = Object.freeze({ hammer: 'inspect', tend: 'tend', pray: 'pray', watch: 'guard' });

/**
 * `@drusniel/procedural-npc` for town residents (`libraryPeople` in config/exploration.yaml),
 * in place of the stand-ins that `TownCrowd` draws. `NpcSystem` moves them. Nothing is loaded before the first of those
 * towns is near, and a town's bodies are let go with its people.
 */
export class MadePeople {
  #towns = new Map();
  #activities = new WeakMap();
  #library = undefined;
  #builder = null;

  /**
   * @param {object} options
   * @param {{ towns: string[], anatomy?: string[], materialMode?: string, jobs: object, tools: object, meetingMeters: number, stopSeconds: number, bodies: number, simplerMeters: number, pictureMeters: number }} options.settings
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

  /** Whether a town uses generated people. */
  covers({ name, outpost }) {
    return !outpost && (this.settings.towns.includes('*') || this.settings.towns.includes(name));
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
    return planTownBodies(records, { key, culture, anatomy: this.settings.anatomy, tools: this.settings.tools, bodies: this.settings.bodies, wardrobe: this.wardrobe, library: this.#library });
  }

  /** What is needed to draw somebody whom `cast` has marked: the people of their town. */
  async load({ kind, made: { plan } }) {
    if (!this.#towns.has(kind)) {
      const task = this.#build(plan).catch(error => {
        if (!this.disposed) console.warn('Town body build failed. Using stand-ins until the next visit.', error);
        return null;
      });
      this.#towns.set(kind, task);
    }
    const standIn = await this.#towns.get(kind);
    return standIn ? { standIn, drawnBy: this } : null;
  }

  async #build(plan) {
    const { createBuilder, createNpcCrowd, normalizeNpcRecipe, resolveNpc } = this.#library;
    this.#builder ??= createBuilder();
    const looks = await Promise.all(plan.bodies.map((recipe) => this.#builder.look(recipe)));
    if (this.disposed) throw new Error('The people library was closed.');
    const { simplerMeters: simpler, pictureMeters: flat } = this.settings;
    const crowd = createNpcCrowd(looks, { materialMode: this.settings.materialMode, materialOwner: this.renderer, copies: plan.people.length, palettes: plan.people.map((recipe) => resolveNpc(normalizeNpcRecipe(recipe))), simpler, flat, gone: GONE });
    this.#activities.set(crowd, new this.#library.TownActivities());
    this.group.add(crowd);
    this.onInstalled(crowd);
    // Until they are painted, and if they cannot be, everybody keeps a body.
    crowd.paint(this.renderer).catch((error) => { if (crowd.parent) console.warn('The people cannot be drawn as pictures.', error); });
    return { crowd, looks };
  }

  /** Somebody of a town, for `move` and `remove`. */
  add({ made: { body, colours, gesture }, seed, profession, trade, sector, role }, { standIn: { crowd, looks } }) {
    const figure = crowd.join(body, colours + 1, (seed >>> 0) % 997 / 997);
    const { wear, body: shape } = looks[body].dna;
    const { jobs = {}, stopSeconds, meetingMeters } = this.settings;
    const job = [profession, trade, sector, role].find(key => Object.hasOwn(jobs, key));
    const still = (job && jobs[job]) ?? AT_WORK[gesture] ?? (seed % 2 ? 'buy' : 'greet');
    return { figure, crowd, height: shape.height, still, wear, stopSeconds, meetingMeters };
  }

  remove({ figure, crowd }) {
    this.#activities.get(crowd).remove(figure);
    crowd.leave(figure);
  }

  move({ figure, crowd, still, wear }, { position: { x, y, z }, yaw }, walked, seconds, { leg = 0 } = {}) {
    const walking = walked > 0 && seconds > 0;
    Object.assign(figure, { x, y, z });
    if (walking || figure.doing === 'walk') figure.yaw = yaw;
    figure.speed = walking ? walked / seconds : undefined;
    this.#activities.get(crowd).set(figure, walking ? 'walk' : leg ? 'buy' : still, wear);
  }

  /** Once a frame, after everybody has moved. */
  update(seconds, camera) {
    for (const crowd of this.group.children) {
      this.#activities.get(crowd).step(seconds);
      crowd.update(seconds, camera);
    }
  }

  /** Lets go of the towns none of `records` lives in. Their people have to be removed before. */
  retain(records) {
    const kinds = new Set([...records].map(({ kind }) => kind));
    for (const [kind, task] of this.#towns) {
      if (kinds.has(kind)) continue;
      this.#towns.delete(kind);
      task.then(result => result?.crowd.dispose());
    }
  }

  dispose() {
    this.disposed = true;
    this.retain([]);
    this.#builder?.dispose();
    this.group.removeFromParent();
  }
}
