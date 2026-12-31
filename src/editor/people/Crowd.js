import { frame } from '../../config/FrameArchitecture.js';
import * as THREE from 'three/webgpu';

/** Numbers to a person, in fours; the last of `trim`, `hair` and `skin` is spare and `light` is the place's own. */
const GROUPS = Object.freeze(['place', 'pose', 'light', 'cloth', 'trim', 'hair', 'skin']);
const SIZE = GROUPS.length * 4, AT = Object.freeze(Object.fromEntries(GROUPS.map((name, index) => [name, index * 4])));
function dirty(data, start, count) {
  if (!frame.crowdDirtyRows) { data.needsUpdate = true; return; }
  const range = data.updateRanges[0];
  if (!range) data.addUpdateRange(start, count);
  else {
    const end = Math.max(range.start + range.count, start + count);
    range.start = Math.min(range.start, start);
    range.count = end - range.start;
  }
  data.needsUpdate = true;
}

function copyChanged(array, at, values) {
  let changed = false;
  for (let i = 0; i < values.length; i++) {
    const value = Math.fround(values[i]);
    if (array[at + i] === value) continue;
    array[at + i] = value;
    changed = true;
  }
  return changed;
}

/** People a look has room for at first; it doubles when there are more. */
const ROOM = 4;

/**
 * Draws people, and animals as they are made alike: everyone of one look at once. A look is a geometry (Wardrobe's `key`); dyes, place and pose are each
 * person's own. How light falls on them is the material's business, and the `light` numbers whatever it makes of them.
 */
export class Crowd {
  #looks = new Map();
  #geometries = new Map();

  /**
   * @param {object} options
   * @param {(look: object) => THREE.BufferGeometry} options.geometryOf what those of a look have in common
   * @param {THREE.Material} options.material built on `personNodes`
   * @param {?THREE.Material} [options.ground] drawn as a disc under each person, where nothing else casts a shadow
   * @param {(mesh: THREE.Mesh) => void} [options.onMesh] for each mesh that is added
   */
  constructor({ geometryOf, material, ground = null, onMesh = () => {} }) {
    Object.assign(this, { geometryOf, material, ground, onMesh });
    this.group = new THREE.Group();
    this.group.name = 'people';
    this.disc = ground ? new THREE.PlaneGeometry(1, 1) : null;
  }

  #geometry(look) {
    if (!this.#geometries.has(look.key)) this.#geometries.set(look.key, this.geometryOf(look));
    return this.#geometries.get(look.key);
  }

  /** Meshes for `room` people of a look, with whoever was there before. */
  #furnish(set, room) {
    const array = new Float32Array(room * SIZE);
    if (set.data) array.set(set.data.array.subarray(0, set.people.length * SIZE));
    this.#clear(set);
    set.data = new THREE.InstancedInterleavedBuffer(array, SIZE);
    if (!frame.crowdDirtyRows) set.data.setUsage(THREE.DynamicDrawUsage);
    set.meshes = [[set.geometry, this.material], ...(this.ground ? [[this.disc, this.ground]] : [])].map(([source, material]) => {
      const geometry = new THREE.InstancedBufferGeometry();
      // Each mesh frees its own buffers, so none is shared.
      for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute.clone());
      geometry.setIndex(source.index.clone());
      for (const name of GROUPS) geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(set.data, 4, AT[name]));
      const mesh = new THREE.Mesh(geometry, material);
      // Where they stand is known to the shader only.
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.onMesh(mesh);
      return mesh;
    });
  }

  #clear(set) {
    for (const mesh of set.meshes ?? []) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
  }

  /** @param {object} look from `Wardrobe.look` @returns {object} the person, for `write` and `remove` */
  add(look) {
    let set = this.#looks.get(look.key);
    if (!set) this.#looks.set(look.key, set = { geometry: this.#geometry(look), people: [] });
    const person = { set, look, index: set.people.length };
    if (person.index >= (set.data?.count ?? 0)) this.#furnish(set, Math.max(ROOM, (set.data?.count ?? 0) * 2));
    set.people.push(person);
    this.#dye(person);
    dirty(set.data, person.index * SIZE, SIZE);
    this.#count(set);
    return person;
  }

  #dye({ set: { data }, look, index }) {
    const at = index * SIZE;
    for (const name of ['cloth', 'trim', 'hair', 'skin']) new THREE.Color(look[name]).toArray(data.array, at + AT[name]);
    data.array[at + AT.cloth + 3] = look.height;
    for (const name of ['trim', 'hair', 'skin']) data.array[at + AT[name] + 3] = 0;
  }

  #count(set) {
    for (const mesh of set.meshes) {
      mesh.geometry.instanceCount = set.people.length;
      mesh.visible = set.people.length > 0;
    }
  }

  remove(person) {
    const { set, index } = person, last = set.people.pop();
    if (last !== person) {
      set.people[index] = last;
      set.data.array.copyWithin(index * SIZE, last.index * SIZE, (last.index + 1) * SIZE);
      last.index = index;
      dirty(set.data, index * SIZE, SIZE);
    }
    this.#count(set);
  }

  /**
   * @param {object} person from `add`
   * @param {number[]} place x, y, z and the way they look
   * @param {number[]} pose how far forward the left leg, the right arm and the left arm are, and how much of them is seen
   * @param {number[]} [light] four numbers for the material
   */
  write({ set: { data }, index }, place, pose, light = null) {
    const at = index * SIZE;
    if (!frame.crowdDirtyRows) {
      data.array.set(place, at + AT.place);
      data.array.set(pose, at + AT.pose);
      if (light) data.array.set(light, at + AT.light);
      data.needsUpdate = true;
      return;
    }
    const moved = copyChanged(data.array, at + AT.place, place);
    const posed = copyChanged(data.array, at + AT.pose, pose);
    const lit = light && copyChanged(data.array, at + AT.light, light);
    if (moved || posed || lit) dirty(data, at, lit ? AT.cloth : AT.light);
  }

  /** What else a material asks for: the fourth numbers of `trim`, `hair` and `skin`. */
  writeSpare({ set: { data }, index }, a, b = 0, c = 0) {
    const at = index * SIZE;
    if (data.array[at + AT.trim + 3] === Math.fround(a) && data.array[at + AT.hair + 3] === Math.fround(b)
        && data.array[at + AT.skin + 3] === Math.fround(c)) return;
    dirty(data, at + AT.trim, SIZE - AT.trim);
    [data.array[at + AT.trim + 3], data.array[at + AT.hair + 3], data.array[at + AT.skin + 3]] = [a, b, c];
  }

  dispose() {
    for (const set of this.#looks.values()) { this.#clear(set); set.geometry.dispose(); }
    this.#looks.clear();
    this.#geometries.clear();
    this.disc?.dispose();
    this.material.dispose();
    this.ground?.dispose();
    this.group.removeFromParent();
  }
}
