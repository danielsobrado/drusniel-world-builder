import { Crowd } from '../people/Crowd.js';
import { figuresFrom } from '../people/figureGeometry.js';
import { personPose } from '../people/personPose.js';
import { createWorldPersonMaterial } from '../people/worldPersonMaterial.js';

/** How fast one takes up and leaves off walking, in shares a second; and metres to two steps for each metre of height. */
const EASE = 6, STRIDE = 0.78;

/** Draws the stand-in people among a town's residents for `NpcSystem`, which moves them. */
export class TownCrowd {
  #crowd = null;

  /** @param {{ root: import('three').Object3D, library: import('../people/PeopleLibrary.js').PeopleLibrary, onInstalled?: Function }} options */
  constructor({ root, library, onInstalled }) {
    Object.assign(this, { root, library, onInstalled });
    this.seconds = 0;
  }

  /** What is needed to draw anybody; throws where it cannot be had. */
  async load() {
    const cast = await this.library.open();
    if (!cast) throw new Error('No stand-in people.');
    return { standIn: cast };
  }

  #open({ parts }) {
    const crowd = new Crowd({
      geometryOf: figuresFrom(parts), material: createWorldPersonMaterial(),
      onMesh: (mesh) => { mesh.castShadow = mesh.receiveShadow = true; this.onInstalled?.(mesh); },
    });
    this.root.add(crowd.group);
    return crowd;
  }

  add({ race, trade, seed }, { standIn }) {
    this.#crowd ??= this.#open(standIn);
    const figure = this.#crowd.add(standIn.wardrobe.look({ race, trade, seed }));
    return { figure, phase: seed % 7, stride: 0, late: seed % 11 };
  }

  remove({ figure }) {
    this.#crowd.remove(figure);
  }

  /** @param {object} walker from `add` @param {{ position: object, yaw: number }} at @param {number} walked metres since the last call @param {boolean} [menacing] whether they stand over somebody */
  move(walker, { position: { x, y, z }, yaw }, walked, seconds, menacing = false) {
    const { figure, late } = walker, { height, gesture } = figure.look, walking = walked > 0;
    walker.phase += walked / (STRIDE * height) * Math.PI * 2;
    walker.stride += (Number(walking) - walker.stride) * Math.min(1, EASE * seconds);
    // There is no anvil in the street.
    const { rise, limbs } = personPose({ ...walker, gesture: menacing ? 'menace' : gesture, working: !walking && (menacing || gesture !== 'hammer'), seconds: this.seconds + late });
    this.#crowd.write(figure, [x, y + rise * height, z, yaw], [...limbs, 1]);
  }

  dispose() {
    this.#crowd?.dispose();
    this.#crowd = null;
  }
}
