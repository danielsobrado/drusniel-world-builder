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
  #detail = null;

  /**
   * @param {object} options
   * @param {{ towns: string[], anatomy?: string[], realismRaces?: string[], dialogueEnabled?: boolean, materialMode?: string, jobs: object, tools: object, meetingMeters: number, stopSeconds: number, bodies: number, simplerMeters: number, pictureMeters: number, cacheMiB?: number }} options.settings
   * @param {import('../Wardrobe.js').Wardrobe} options.wardrobe
   * @param {THREE.WebGPURenderer} options.renderer
   * @param {(x:number,z:number)=>number} [options.heightAt]
   * @param {(mesh: THREE.Object3D) => void} [options.onInstalled]
   * @param {() => Promise<object>} [options.open] gives what `npcLibrary.js` exports
   */
  constructor({ settings, wardrobe, renderer, heightAt, onInstalled = () => {}, open = () => import('./npcLibrary.js') }) {
    if (heightAt && settings.dialogueEnabled) this.ground = (x, z) => {
      const height = heightAt(x, z);
      const dx = heightAt(x - 0.04, z) - heightAt(x + 0.04, z);
      const dz = heightAt(x, z - 0.04) - heightAt(x, z + 0.04);
      const size = Math.hypot(dx, 0.08, dz);
      return { height, normal: [dx / size, 0.08 / size, dz / size] };
    };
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
    return planTownBodies(records, { key, culture, anatomy: this.settings.anatomy, realismRaces: this.settings.realismRaces, tools: this.settings.tools, bodies: this.settings.bodies, wardrobe: this.wardrobe, library: this.#library });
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
    // Bodies it keeps are shared between towns. A crowd only uploads them, and frees no more than its own copy on the graphics card.
    this.#builder ??= createBuilder({ cacheBytes: (this.settings.cacheMiB ?? 0) * 2 ** 20 });
    const looks = await Promise.all(plan.bodies.map((recipe) => this.#builder.look(recipe)));
    if (this.disposed) throw new Error('The people library was closed.');
    const { simplerMeters: simpler, pictureMeters: flat } = this.settings;
    if (this.settings.dialogueEnabled) {
      this.#detail ??= new this.#library.ResidentDetail(this.#builder, { materialOwner: this.renderer, materialMode: this.settings.materialMode });
    }
    const palettes = plan.people.map((recipe) => resolveNpc(normalizeNpcRecipe(recipe)));
    const crowd = createNpcCrowd(looks, { materialMode: this.settings.materialMode, materialOwner: this.renderer, copies: plan.people.length, palettes, simpler, flat, gone: GONE });
    this.#activities.set(crowd, new this.#library.TownActivities());
    this.group.add(crowd);
    this.onInstalled(crowd);
    // Until they are painted, and if they cannot be, everybody keeps a body.
    crowd.paint(this.renderer).catch((error) => { if (crowd.parent) console.warn('The people cannot be drawn as pictures.', error); });
    return { crowd, looks, bodies: plan.bodies, palettes };
  }

  /** Somebody of a town, for `move` and `remove`. */
  add({ made: { body, colours, gesture }, seed, profession, trade, sector, role }, { standIn: { crowd, looks, bodies, palettes } }) {
    const figure = crowd.join(body, colours + 1, (seed >>> 0) % 997 / 997);
    this.#detail?.watch({ member: figure, ground: this.ground, id: String(seed) + '-' + colours, parent: crowd, recipe: bodies[body], palette: palettes[colours] });
    const { wear, body: shape } = looks[body].dna;
    const { jobs = {}, stopSeconds, meetingMeters } = this.settings;
    const job = [profession, trade, sector, role].find(key => Object.hasOwn(jobs, key));
    const still = (job && jobs[job]) ?? AT_WORK[gesture] ?? (seed % 2 ? 'buy' : 'greet');
    return { figure, crowd, height: shape.height, still, wear, stopSeconds, meetingMeters };
  }

  remove({ figure, crowd }) {
    this.#detail?.remove(figure);
    this.#activities.get(crowd).remove(figure);
    crowd.leave(figure);
  }

  move({ figure, crowd, still, wear }, { position: { x, y, z }, yaw }, walked, seconds, { leg = 0 } = {}) {
    const walking = walked > 0 && seconds > 0;
    Object.assign(figure, { x, y, z });
    if (walking || figure.doing === 'walk') figure.yaw = yaw;
    figure.speed = walking ? walked / seconds : undefined;
    const run = walking && figure.motion?.locomotion && figure.speed > figure.motion.pace * (figure.doing === 'run' ? 1.38 : 1.62);
    const travel = run ? 'run' : 'walk';
    this.#activities.get(crowd).set(figure, walking ? travel : leg ? 'buy' : still, wear);
  }

  /** Once a frame, after everybody has moved. */
  update(seconds, camera) {
    this.#detail?.update(seconds, camera);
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
    this.#detail?.dispose();
    this.retain([]);
    this.#builder?.dispose();
    this.group.removeFromParent();
  }
}
