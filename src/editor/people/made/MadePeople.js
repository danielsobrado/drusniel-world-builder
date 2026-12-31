import * as THREE from 'three/webgpu';
import { BodyShop } from './BodyShop.js';
import { FightingBody } from './FightingBody.js';
import { activityOf } from './activity.js';

/**
 * `@drusniel/procedural-npc` for town residents (`libraryPeople` in config/exploration.yaml),
 * in place of the stand-ins that `TownCrowd` draws. `NpcSystem` moves them. Nothing is loaded before the first of those
 * towns is near, and a town's bodies are let go with its people.
 */
export class MadePeople {
  #towns = new Map();
  #activities = new WeakMap();
  #detail = null;

  /**
   * @param {object} options
   * @param {{ towns: string[], anatomy?: string[], realismRaces?: string[], dialogueEnabled?: boolean, materialMode?: string, jobs: object, tools: object, meetingMeters: number, stopSeconds: number, bodies: number, simplerMeters: number, pictureMeters: number, cacheMiB?: number, fighters?: boolean }} options.settings
   * @param {import('../Wardrobe.js').Wardrobe} options.wardrobe
   * @param {THREE.WebGPURenderer} options.renderer
   * @param {(x:number,z:number)=>number} [options.heightAt]
   * @param {(mesh: THREE.Object3D) => void} [options.onInstalled]
   * @param {() => Promise<object>} [options.open] gives what `npcLibrary.js` exports
   * @param {BodyShop} [options.shop] where bodies come from; whoever hands one in disposes of it
   */
  constructor({ settings, wardrobe, renderer, heightAt, onInstalled = () => {}, open, shop = null }) {
    if (heightAt && settings.dialogueEnabled) this.ground = (x, z) => {
      const height = heightAt(x, z);
      const dx = heightAt(x - 0.04, z) - heightAt(x + 0.04, z);
      const dz = heightAt(x, z - 0.04) - heightAt(x, z + 0.04);
      const size = Math.hypot(dx, 0.08, dz);
      return { height, normal: [dx / size, 0.08 / size, dz / size] };
    };
    Object.assign(this, { settings, renderer, onInstalled, shop: shop ?? new BodyShop({ settings, wardrobe, renderer, open }), ownsShop: !shop });
    this.group = new THREE.Group();
    this.group.name = 'made-people';
    this.disposed = false;
  }

  /** Whether a town uses generated people, or a camp of those who can be fought. */
  covers({ name, outpost }) {
    return (!outpost || (outpost === 'camp' && this.settings.fighters === true)) && (this.settings.towns.includes('*') || this.settings.towns.includes(name));
  }

  /** Whether it is known by now who can be drawn; asks for the library the first time. */
  ready() {
    return this.shop.ready();
  }

  /** Records of a town, those the library can draw marked as its own. `key` changes with who lives there. */
  cast(records, town) {
    return this.shop.cast(records, town);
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
    const { library } = this.shop, built = await this.shop.build(plan), { crowd } = built;
    if (this.disposed) { crowd.dispose(); throw new Error('The town has gone.'); }
    if (this.settings.dialogueEnabled) {
      this.#detail ??= new library.ResidentDetail(this.shop.builder, { materialOwner: this.renderer, materialMode: this.settings.materialMode });
    }
    this.#activities.set(crowd, new library.TownActivities());
    this.group.add(crowd);
    this.onInstalled(crowd);
    // Until they are painted, and if they cannot be, everybody keeps a body.
    crowd.paint(this.renderer).catch((error) => { if (crowd.parent) console.warn('The people cannot be drawn as pictures.', error); });
    return built;
  }

  /** Somebody of a town, for `move` and `remove`. */
  add(record, { standIn: { crowd, looks, bodies, palettes } }) {
    const { made: { body, colours, gesture }, seed, hostile } = record, figure = crowd.join(body, colours + 1, (seed >>> 0) % 997 / 997);
    // Whoever fights keeps to the crowd: their detail knows nothing of blows.
    if (!hostile) this.#detail?.watch({ member: figure, ground: this.ground, id: String(seed) + '-' + colours, parent: crowd, recipe: bodies[body], palette: palettes[colours] });
    const { wear, body: { height } } = looks[body].dna, { jobs, stopSeconds, meetingMeters } = this.settings;
    const fighting = hostile ? new FightingBody(figure, height, this.shop.library.BLOW) : null;
    return { figure, crowd, height, still: activityOf(record, gesture, jobs), wear, stopSeconds, meetingMeters, fighting };
  }

  remove({ figure, crowd }) {
    this.#detail?.remove(figure);
    this.#activities.get(crowd).remove(figure);
    crowd.leave(figure);
  }

  /** @param {{ leg?: number, swing?: ?number, struck?: number, fallen?: number, shown?: number }} [doing] the leg of their route, and what `FightingBody` shows */
  move({ figure, crowd, still, wear, fighting }, { position: { x, y, z }, yaw }, walked, seconds, { leg = 0, swing = null, struck = Infinity, fallen = 0, shown = 1 } = {}) {
    const walking = walked > 0 && seconds > 0, activities = this.#activities.get(crowd);
    Object.assign(figure, { x, y, z });
    if (fighting?.show({ swing, struck, fallen, shown }, walking)) {
      activities.remove(figure);
      figure.yaw = yaw;
      return;
    }
    if (walking || figure.doing === 'walk') figure.yaw = yaw;
    figure.speed = walking ? walked / seconds : undefined;
    const run = walking && figure.motion?.locomotion && figure.speed > figure.motion.pace * (figure.doing === 'run' ? 1.38 : 1.62);
    const travel = run ? 'run' : 'walk';
    activities.set(figure, walking ? travel : leg ? 'buy' : still, wear);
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
    if (this.ownsShop) this.shop.dispose();
    this.group.removeFromParent();
  }
}
