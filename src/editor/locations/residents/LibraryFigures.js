import * as THREE from 'three/webgpu';
import { Crowd } from '../../people/Crowd.js';
import { activityOf } from '../../people/made/activity.js';
import { createResidentShadowMaterial, libraryResidentLight } from './residentMaterials.js';

const DISC = Object.freeze({ key: 'disc', cloth: '#000000', trim: '#000000', hair: '#000000', skin: '#000000' });

/** People of a place drawn by `@drusniel/procedural-npc`, in the light baked there. `LocationResidents` says where they are. */
export class LibraryFigures {
  /**
   * @param {import('../../people/made/BodyShop.js').BodyShop} shop opened
   * @param {object} plan from `BodyShop.cast`
   */
  static async create(shop, plan) {
    return new LibraryFigures(shop, await shop.build(plan, { castShadow: false, lighting: libraryResidentLight }));
  }

  constructor({ settings: { jobs }, library: { TownActivities } }, { crowd, looks }) {
    Object.assign(this, { crowd, looks, jobs, TownActivities });
    this.discs = new Crowd({ geometryOf: () => new THREE.PlaneGeometry(1, 1), material: createResidentShadowMaterial() });
    this.group = new THREE.Group();
    this.group.name = 'library-people';
    this.group.add(crowd, this.discs.group);
  }

  /** @param {object} record with `made` from `BodyShop.cast` */
  add(record) {
    const { made: { body, colours, gesture }, seed } = record, { wear, body: { height } } = this.looks[body].dna;
    const figure = this.crowd.join(body, colours + 1, seed % 997 / 997);
    figure.light = new Float32Array(8);
    // Each has their own: the place says who stands with whom.
    return { figure, height, wear, still: activityOf(record, gesture, this.jobs), activities: new this.TownActivities(), disc: this.discs.add({ ...DISC, height }) };
  }

  /**
   * @param {object} someone from `add`
   * @param {object} person from `ResidentRoutines`
   * @param {{ lamps: number[], sun: number, sky: number, toward: number[] }} light
   */
  write({ figure, wear, still, activities, disc }, { x, y, z, yaw, here, next, pace, working, company, shown }, { lamps, sun, sky, toward }) {
    const walking = here !== next;
    Object.assign(figure, { x, y, z, yaw, speed: walking ? pace : undefined, hidden: shown <= 0 });
    activities.set(figure, walking ? 'walk' : working ? still : company ? 'talk' : 'idle', wear);
    figure.light.set([...lamps, sun, sky, ...toward, shown]);
    this.discs.write(disc, [x, y, z, yaw], [0, 0, 0, shown]);
  }

  update(people, seconds, camera) {
    for (const { activities } of people) activities.step(seconds);
    this.crowd.update(seconds, camera);
  }

  /** Lets the renderer compile everybody, seen or not. The next `update` hides again whoever is out of sight. */
  reveal() {
    for (const mesh of this.crowd.children) mesh.visible = true;
  }

  dispose() {
    this.crowd.dispose();
    this.discs.dispose();
    this.group.removeFromParent();
  }
}
