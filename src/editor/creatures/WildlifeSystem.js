import * as THREE from 'three/webgpu';
import { swing, toppled } from '../combat/swing.js';
import { Crowd } from '../people/Crowd.js';
import { createWorldPersonMaterial } from '../people/worldPersonMaterial.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { createSeededRandom } from '../wildlife/math.js';
import { Bestiary } from './Bestiary.js';
import { beastPose } from './beastPose.js';
import { inBurrow, wayTo } from './burrow.js';
import { animalsOf, herdsNear } from './habitats.js';
import { MOOD, goTowards, instinct, turnTo } from './instinct.js';

/** Metres at which a spot counts as reached. */
const ARRIVED = 0.6;
/** How fast an animal takes up going and running, in shares a second, and comes into sight and goes out of it. */
const EASE = 5, FADE = 1.2;
/** Seconds between two walks: at least, and how many more there may be; and how often a beast with a cave lies down in it. */
const REST = [3, 11], INDOORS = 0.45;
/** Metres to two steps for each metre of the back's height, walking and running. */
const STRIDE = [1.1, 2.6];
/** Metres one runs on from where the person is. */
const AWAY = 14;
/** Half the width of a body lying on its side, in shares of its girth. */
const LYING = 0.8;

/**
 * The animals near the player: herds and small game by biome, beasts about their caves, and what is kept in towns
 * (config/wildlife.yaml). They graze and wander, run from a person or come at one, and go home again. Nothing is made
 * before the first of them is near.
 */
export class WildlifeSystem {
  #crowd = null;

  /**
   * @param {object} options
   * @param {object} options.terrainView
   * @param {object} options.config from config/wildlife.yaml
   * @param {(x: number, z: number) => boolean} options.canStand whether a spot is free of what a town has built
   * @param {?import('../combat/Combat.js').Combat} [options.combat] without it they only threaten
   */
  constructor({ scene, terrainView, config, canStand, onInstalled, combat = null }) {
    Object.assign(this, { terrainView, config, onInstalled, combat, free: canStand });
    this.bestiary = new Bestiary(config);
    this.root = new THREE.Group();
    this.root.name = 'wildlife';
    scene.add(this.root);
    this.animals = new Map();
    this.groups = new Map();
    this.generator = null;
    this.nextRefresh = 0;
    this.seconds = 0;
  }

  #open() {
    const crowd = new Crowd({
      geometryOf: Bestiary.geometryOf, material: createWorldPersonMaterial(),
      onMesh: (mesh) => { mesh.castShadow = mesh.receiveShadow = true; this.onInstalled?.(mesh); },
    });
    this.root.add(crowd.group);
    return crowd;
  }

  /** Dry ground with nothing built on it. */
  canStand = (x, z) => {
    const height = this.terrainView.getCanonicalHeight(x, z);
    if (!Number.isFinite(height) || !this.free(x, z)) return false;
    const water = this.terrainView.getCanonicalWater?.(x, z);
    return !(water?.coverage > 0.5 && water.surfaceHeight > height + 0.1);
  };

  /** Places and herds about, as `[key, make]`. */
  #around(focus) {
    const { worldStore } = this.terrainView, { generator, tileSize } = worldStore, field = generator.ensureSettlementField?.() ?? null, { appear } = this.config;
    const world = {
      bestiary: this.bestiary, focus, radius: appear, tileSize, canStand: this.canStand, worldSeed: generator.worldSeed ?? generator.seed ?? 1,
      tileAt: (x, z) => worldStore.getTile(Math.floor(x / tileSize), Math.floor(-z / tileSize)),
      settled: (x, z) => field !== null && field.candidates(x / tileSize, -z / tileSize).length > 0,
    };
    const places = (field?.entriesNear(focus.x / tileSize, -focus.z / tileSize, appear / tileSize) ?? []).map(({ entry }) => [`place:${entry.settlement.id}`, () => animalsOf(entry.settlement, field.ensurePlan(entry).plan, world)]);
    return [...places, ...herdsNear(world)];
  }

  /** Lets in who has come near, nearest first, and out who is far. */
  refresh(focus) {
    const { appear, vanish, most } = this.config, far = ({ x, z }) => Math.hypot(x - focus.x, z - focus.z), wanted = [], seen = new Set();
    for (const [key, make] of this.#around(focus)) {
      seen.add(key);
      if (!this.groups.has(key)) this.groups.set(key, make());
      wanted.push(...this.groups.get(key)?.members ?? []);
    }
    for (const key of this.groups.keys()) if (!seen.has(key)) this.groups.delete(key);
    for (const animal of this.animals.values()) if (far(animal) > vanish) animal.leaving = true;
    const near = wanted.filter(({ id, home }) => !this.animals.has(id) && !this.combat?.isBuried(id) && far(home) <= appear).sort((a, b) => far(a.home) - far(b.home));
    for (const member of near.slice(0, Math.max(0, most - this.animals.size))) this.#admit(member);
  }

  #admit({ id, name, seed, home, wander, burrow }) {
    this.#crowd ??= this.#open();
    const species = this.bestiary.species[name], random = createSeededRandom(seed), indoors = burrow && random() < INDOORS, at = indoors ? burrow.chamber : home;
    const figure = this.#crowd.add(this.bestiary.look(name, seed)), { height } = figure.look, root = new THREE.Object3D();
    this.animals.set(id, {
      // As a foe (Combat).
      id, name: Bestiary.nameOf(name), position: root.position, radius: species.plan.long * height / 2, height: species.plan.back * height, vigour: this.combat?.vigour(species.life) ?? null, species, figure, home, burrow, random, x: at.x, z: at.z, yaw: random() * Math.PI * 2, target: null, rest: random() * REST[1], mood: MOOD.calm,
      nature: { ...species, wander, reach: species.plan.long * 0.6 + 1.1 }, phase: random() * 6, stride: 0, haste: 0, shown: 0, leaving: false, late: random() * 20,
      // As a walker of the meadow's (creatureGrassPress).
      root, definition: { targetHeight: species.plan.back },
    });
  }

  #remove(animal) {
    if (animal.vigour?.slain) this.combat.bury(animal.id);
    this.#crowd.remove(animal.figure);
    this.animals.delete(animal.id);
  }

  /** Where one goes of its own accord: about its home, or into its cave. */
  #stroll({ home, burrow, nature, random }) {
    if (burrow && random() < INDOORS) return burrow.chamber;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const turn = random() * Math.PI * 2, out = Math.sqrt(random()) * nature.wander, spot = { x: home.x + Math.sin(turn) * out, z: home.z + Math.cos(turn) * out };
      if (this.canStand(spot.x, spot.z)) return spot;
    }
    return home;
  }

  /** Goes on with what its mood has it do. @returns {number} metres gone */
  #act(animal, person, dt) {
    const { species, burrow, mood } = animal, stands = burrow ? (x, z) => inBurrow(burrow, x, z) || this.canStand(x, z) : this.canStand;
    const go = (goal, speed) => goTowards(animal, wayTo(burrow, animal, goal), speed, dt, stands);
    if (mood === MOOD.flee) {
      const apart = Math.hypot(animal.x - person.x, animal.z - person.z) || 1;
      // One goal for a while: a new one each frame would have it look for its way each frame.
      if (!animal.target?.fled || Math.hypot(animal.x - animal.target.x, animal.z - animal.target.z) < 3) animal.target = { fled: true, x: animal.x + (animal.x - person.x) / apart * AWAY, z: animal.z + (animal.z - person.z) / apart * AWAY };
      return go(animal.target, species.temper === 'calm' ? species.walk * 1.8 : species.run);
    }
    if (mood === MOOD.menace) { turnTo(animal, Math.atan2(person.x - animal.x, person.z - animal.z), dt); return 0; }
    if (mood === MOOD.chase) { Object.assign(animal.prey ??= {}, person); return go(animal.prey, species.run); }
    if (mood === MOOD.home) return go(animal.home, species.walk * 1.8);
    if (animal.target?.fled) animal.target = null;
    if (!animal.target) {
      animal.rest -= dt;
      if (animal.rest <= 0) animal.target = this.#stroll(animal);
      return 0;
    }
    const gone = go(animal.target, species.walk);
    if (gone === 0 || Math.hypot(animal.target.x - animal.x, animal.target.z - animal.z) < ARRIVED) { animal.target = null; animal.rest = REST[0] + animal.random() * REST[1]; }
    return gone;
  }

  /** One that has been slain lies where it fell, and then is gone. */
  #lie(animal, dt) {
    const { vigour: { fallen }, root: { position }, figure, species: { plan } } = animal, over = toppled(fallen), at = this.terrainView.floatingOrigin.toRender(animal.x, animal.z);
    if (fallen > this.combat.config.foes.lies) animal.leaving = true;
    animal.shown = Math.max(0, animal.shown - (animal.leaving ? dt / FADE : 0));
    position.set(at.x, this.terrainView.getCanonicalHeight(animal.x, animal.z), at.z);
    this.#crowd.writeSpare(figure, over);
    this.#crowd.write(figure, [position.x, position.y + Math.sin(over) * plan.girth * LYING * figure.look.height, position.z, animal.yaw], [0.25, -0.2, -0.3, animal.shown]);
  }

  #move(animal, person, dt) {
    const { species, home, figure, vigour } = animal, { look: { height } } = figure;
    vigour?.pass(dt);
    if (vigour?.slain) { this.#lie(animal, dt); return; }
    animal.mood = instinct(animal.mood, vigour ? this.combat.roused(animal.nature, vigour) : animal.nature, {
      person: person ? Math.hypot(person.x - animal.x, person.z - animal.z) : Infinity,
      personFromHome: person ? Math.hypot(person.x - home.x, person.z - home.z) : Infinity,
      fromHome: Math.hypot(animal.x - home.x, animal.z - home.z),
    });
    if (vigour && species.bite && swing(animal, animal.mood === MOOD.menace, species.bite[1], this.combat, dt) && this.combat.reaches(person, animal.position)) this.combat.blow(species.bite[0], animal.name);
    const gone = this.#act(animal, person, dt), fast = gone / dt > species.walk * 2.2;
    animal.stride += (Number(gone > 0) - animal.stride) * Math.min(1, EASE * dt);
    animal.haste += (Number(fast) - animal.haste) * Math.min(1, EASE * dt);
    animal.phase += gone / (species.plan.back * height * (STRIDE[0] + (STRIDE[1] - STRIDE[0]) * animal.haste)) * Math.PI * 2;
    animal.shown = Math.min(1, Math.max(0, animal.shown + (animal.leaving ? -1 : 1) * dt / FADE));
    const { position } = animal.root, at = this.terrainView.floatingOrigin.toRender(animal.x, animal.z), { rise, reach, limbs } = beastPose(species, { ...animal, seconds: this.seconds + animal.late });
    position.set(at.x, this.terrainView.getCanonicalHeight(animal.x, animal.z), at.z);
    this.#crowd.write(figure, [position.x + Math.sin(animal.yaw) * reach, position.y + rise * height, position.z + Math.cos(animal.yaw) * reach, animal.yaw], [...limbs, animal.shown]);
  }

  /**
   * @param {number} dt
   * @param {{ x: number, z: number }} focus canonical
   * @param {?{ x: number, z: number }} person the player, where they walk the world themselves
   */
  update(dt, focus, person, timestamp) {
    const { generator } = this.terrainView.worldStore;
    if (this.generator !== generator) { this.clear(); this.generator = generator; }
    if (timestamp >= this.nextRefresh) { this.nextRefresh = timestamp + this.config.refreshSeconds * 1000; this.refresh(focus); }
    const step = Math.min(dt, 0.1);
    if (step > 0) {
      this.seconds += step;
      for (const animal of this.animals.values()) {
        if (animal.leaving && animal.shown === 0) this.#remove(animal);
        else this.#move(animal, person, step);
      }
    }
    PerfCounters.set('residentAnimalCount', this.animals.size);
  }

  /** Where those are that would come at the player, in render space. */
  * hostiles() {
    for (const { species, position, vigour } of this.animals.values()) if (species.temper === 'fierce' && !vigour?.slain) yield position;
  }

  /** Those that can be hurt, for `Combat`. */
  * foes() {
    for (const animal of this.animals.values()) if (animal.vigour) yield animal;
  }

  clear() {
    for (const animal of [...this.animals.values()]) this.#remove(animal);
    this.groups.clear();
    this.nextRefresh = 0;
  }

  dispose() {
    this.clear();
    this.#crowd?.dispose();
    this.root.removeFromParent();
  }
}
