import * as THREE from 'three';

export const MOCK_PEOPLE_SCHEMA = 'drusniel-mock-people-1';
/** Whose colour a vertex has: its own, or that of the wearer's cloth, trimming, hair or skin. */
export const ROLE = Object.freeze({ own: 0, cloth: 1, trim: 2, hair: 3, skin: 4 });

/** The kit is bright as a toy; its own colours are brought this far toward grey, and darkened, to stand in our light. */
const MUTED = 0.42, DIMMED = 0.72;
/** A dye's own brightness is kept where its swatch was this much over the middle one. */
const DYE_SHADE = 0.66;

/** The cut-up CC0 characters (scripts/build-mock-people.mjs), read once, the first time anybody needs one. */
export class PeopleParts {
  /** @param {{ parts: Record<string, object> }} manifest @param {ArrayBuffer} buffer */
  constructor(manifest, buffer) {
    if (manifest.schema !== MOCK_PEOPLE_SCHEMA) throw new Error(`Unknown people parts "${manifest.schema}".`);
    this.parts = manifest.parts;
    this.buffer = buffer;
  }

  /** @param {string} url without its ending @param {typeof fetch} [load] */
  static async load(url, load = (...args) => globalThis.fetch(...args)) {
    const [manifest, data] = await Promise.all(['json', 'bin'].map(async (ending) => {
      const response = await load(`${url}.${ending}`);
      if (!response.ok) throw new Error(`People parts: HTTP ${response.status}`);
      return ending === 'json' ? response.json() : response.arrayBuffer();
    }));
    return new PeopleParts(manifest, data);
  }

  #need(name) {
    const part = this.parts[name];
    if (!part) throw new Error(`The people have no part "${name}".`);
    return part;
  }

  /** A fresh copy of a part, its `tint` as linear rgb and the role. */
  geometry(name) {
    const { vertices, indices, position, normal, tint, index } = this.#need(name), { buffer } = this, made = new THREE.BufferGeometry();
    const packed = new Int8Array(buffer, normal, vertices * 4), dyes = new Uint8Array(buffer, tint, vertices * 4), colour = new THREE.Color();
    const normals = new Float32Array(vertices * 3), tints = new Float32Array(vertices * 4);
    for (let v = 0; v < vertices; v += 1) {
      for (let axis = 0; axis < 3; axis += 1) normals[v * 3 + axis] = packed[v * 4 + axis] / 127;
      const role = dyes[v * 4 + 3], rgb = [0, 1, 2].map((channel) => dyes[v * 4 + channel] / 255);
      // What is dyed keeps a shade only, written as the root of its share of the middle one.
      if (role === ROLE.own) {
        const { r, g, b } = colour.setRGB(...rgb, THREE.SRGBColorSpace), grey = r * 0.2126 + g * 0.7152 + b * 0.0722;
        tints.set([...[r, g, b].map((channel) => (channel + (grey - channel) * MUTED) * DIMMED), role], v * 4);
      }
      else tints.set([...rgb.map((shade) => (shade * 2) ** 2 * DYE_SHADE), role], v * 4);
    }
    made.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buffer.slice(position, position + vertices * 12)), 3));
    made.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    made.setAttribute('tint', new THREE.BufferAttribute(tints, 4));
    made.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer.slice(index, index + indices * 2)), 1));
    return made;
  }

  /** Where a hand (`l` or `r`) holds things. */
  hand(side) {
    return new THREE.Matrix4().fromArray(this.#need(`hand.${side}`).matrix);
  }

  /** Where a joint is, standing at ease. */
  joint(name) {
    return this.#need(`joint.${name}`).at;
  }
}
