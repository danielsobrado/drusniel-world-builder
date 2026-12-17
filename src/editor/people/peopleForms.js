import * as THREE from 'three';
import { valueNoise3 } from '../locations/gen/noise.js';
import { ROLE } from './PeopleParts.js';

/**
 * What the CC0 characters lack: the marks of a people, clothes over the kit, and the tools of trades. Every piece is a
 * list of geometries in the space of the CC0 body standing at ease (feet at 0, hips at 0.5, shoulders at 1.09, the neck
 * at 1.23 and the crown near 2.2, looking down +z), so that it takes on a race's build with the body. Tools are in the
 * space of the hand: the grip at 0, up along +y.
 */

const LEATHER = 0x5a3c26, WOOD = 0x6b4a2e, IRON = 0x77787c, BRASS = 0xb08a3c, PALE = 0xb8ab90, STRAW = 0x86704a;
/** How far a vertex may lie off its true form, and how much darker stains make it. */
const UNEVEN = 0.02, STAIN = 0.35;

const ball = (radius, scale = [1, 1, 1], detail = [12, 8]) => new THREE.SphereGeometry(radius, ...detail).scale(...scale);
const post = (top, foot, height, sides = 10, open = false) => new THREE.CylinderGeometry(top, foot, height, sides, 2, open);
const cone = (radius, height, sides = 8) => new THREE.ConeGeometry(radius, height, sides, 2);
const block = (...size) => new THREE.BoxGeometry(...size, 2, 2, 2);
/** Part of a sleeve about the body, open behind: `wide` radians of it, in front. */
const around = (top, foot, height, wide) => new THREE.CylinderGeometry(top, foot, height, 12, 3, true, -wide / 2, wide).scale(1, 1, 0.94);
/** A band over one shoulder and under the other arm. */
const sash = (thick = 1) => new THREE.TorusGeometry(0.4, 0.028 * thick, 5, 26).scale(1, 1.08, 1).rotateX(Math.PI / 2).rotateZ(-0.82).scale(0.98, 1, 1);
const ring = (radius, thick, sides = 18) => new THREE.TorusGeometry(radius, thick, 6, sides);

/**
 * One geometry set in place, worn a little.
 * @param {number} colour its own, or for what is dyed a grey: the share of the dye it takes
 */
function piece(geometry, [x, y, z], colour, { turn = [0, 0, 0], role = ROLE.own, worn = 1 } = {}) {
  const made = geometry.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(x, y, z), { position } = made.attributes, own = new THREE.Color(colour), tints = [];
  for (let index = 0; index < position.count; index += 1) {
    const at = [position.getX(index), position.getY(index), position.getZ(index)];
    const stain = 1 - STAIN * valueNoise3(at[0] * 6, at[1] * 6, at[2] * 6, 97);
    position.setXYZ(index, ...at.map((value, axis) => value + (valueNoise3(at[0] * 7, at[1] * 7, at[2] * 7, axis * 31) - 0.5) * 2 * UNEVEN * worn));
    tints.push(own.r * stain, own.g * stain, own.b * stain, role);
  }
  made.deleteAttribute('uv');
  made.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 4));
  return made;
}

const FULL = 0xffffff, dyed = (role, look = {}) => ({ role, ...look }), both = (make) => [-1, 1].flatMap((side) => make(side));
const SKIN = dyed(ROLE.skin), HAIR = dyed(ROLE.hair), CLOTH = dyed(ROLE.cloth), TRIM = dyed(ROLE.trim);

/** An ear as a flat leaf, `out` long and `tall` at its root, its tip raised by `lift`. */
function ear(side, { out, tall, lift }) {
  const shape = new THREE.ConeGeometry(tall, out, 6, 3).scale(1, 1, 0.34);
  return piece(shape, [side * (0.43 + out * 0.4), 1.64 + lift * 0.45, -0.02], FULL, { ...SKIN, turn: [0, 0, side * -(Math.PI / 2 - lift)] });
}

/** Over the head. */
export const HEADWEAR = {
  braidedBeard: () => [
    piece(ball(0.3, [1.05, 0.85, 0.62]), [0, 1.32, 0.3], FULL, HAIR), piece(post(0.22, 0.1, 0.5), [0, 1.08, 0.42], FULL, dyed(ROLE.hair, { turn: [0.12, 0, 0] })),
    piece(post(0.105, 0.105, 0.07), [0, 0.86, 0.4], BRASS), piece(ball(0.1, [1, 1.3, 0.9], [8, 6]), [0, 0.77, 0.39], FULL, HAIR),
  ],
  longNose: () => [piece(cone(0.085, 0.3), [0, 1.62, 0.56], FULL, dyed(ROLE.skin, { turn: [Math.PI / 2 + 0.25, 0, 0] }))],
  pointedEars: () => both((side) => [ear(side, { out: 0.42, tall: 0.14, lift: 0.55 })]),
  wideEars: () => both((side) => [ear(side, { out: 0.66, tall: 0.2, lift: 0.18 })]),
  tusks: () => [piece(ball(0.26, [1.15, 0.6, 0.62]), [0, 1.4, 0.28], FULL, SKIN), ...both((side) => [piece(cone(0.05, 0.22, 6), [side * 0.16, 1.5, 0.46], 0xd8ccb0)])],
  longHair: () => [piece(post(0.44, 0.3, 0.95, 12).scale(1, 1, 0.42), [0, 1.3, -0.33], FULL, HAIR)],
  spiderEyes: () => both((side) => [[0.1, 1.98, 0.42], [0.24, 1.9, 0.4], [0.17, 2.06, 0.34]].map(([x, y, z]) => piece(ball(0.045, [1, 1, 0.6], [8, 5]), [side * x, y, z], 0x14060a, { worn: 0 }))),
  cowl: () => [piece(ball(0.66, [1.16, 1.1, 0.26], [16, 10]), [0, 1.62, -0.28], FULL, SKIN), piece(ball(0.2, [0.9, 0.55, 1.2]), [0, 1.5, 0.42], FULL, SKIN)],
  minerHelmet: () => [
    piece(new THREE.SphereGeometry(0.56, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2), [0, 1.82, 0], 0x8a7a5c), piece(post(0.64, 0.66, 0.05, 18), [0, 1.82, 0.03], 0x7a6a50),
    piece(post(0.11, 0.11, 0.14), [0, 2, 0.54], BRASS, { turn: [Math.PI / 2, 0, 0] }), piece(ball(0.085, [1, 1, 0.5]), [0, 2, 0.62], 0xffe9b0, { worn: 0 }),
  ],
  broadHat: () => [
    piece(post(0.66, 0.72, 0.05, 20), [0, 1.9, 0], STRAW, { worn: 2 }), piece(post(0.42, 0.54, 0.34, 16), [0, 2.06, -0.02], STRAW, { worn: 1.6 }), piece(post(0.545, 0.56, 0.08, 16), [0, 1.95, -0.02], FULL, TRIM),
  ],
  cap: () => [piece(ball(0.57, [1.06, 0.46, 1.06], [16, 8]), [0, 2.02, -0.04], FULL, CLOTH), piece(post(0.52, 0.53, 0.12, 16), [0, 1.87, 0], FULL, TRIM)],
  headscarf: () => [piece(new THREE.SphereGeometry(0.55, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), [0, 1.76, -0.05], FULL, dyed(ROLE.trim, { turn: [-0.5, 0, 0] })), piece(cone(0.2, 0.4), [0, 1.38, -0.46], FULL, dyed(ROLE.trim, { turn: [2.9, 0, 0] }))],
  circlet: () => [piece(ring(0.5, 0.03), [0, 1.95, 0], 0xc8c4d8, { turn: [Math.PI / 2 - 0.12, 0, 0], worn: 0.3 }), piece(ball(0.06, [0.8, 1.3, 0.6], [6, 5]), [0, 1.98, 0.5], 0x9fd0ff, { worn: 0 })],
  veil: () => [piece(post(0.5, 0.62, 1.15, 14, true).scale(1, 1, 0.5), [0, 1.42, -0.32], FULL, TRIM)],
};

/** Over the body. */
export const CLOTHES = {
  apron: () => [piece(around(0.4, 0.47, 0.56, 1.9), [0, 0.5, 0.005], 0x6e5a44), piece(around(0.32, 0.4, 0.28, 1.25), [0, 0.92, 0.02], 0x6e5a44)],
  longRobe: () => [piece(post(0.34, 0.47, 0.62, 16).scale(1, 1, 0.9), [0, 0.35, 0], FULL, CLOTH), piece(post(0.475, 0.485, 0.08, 16).scale(1, 1, 0.9), [0, 0.07, 0], FULL, TRIM)],
  longSkirt: () => [piece(post(0.35, 0.48, 0.5, 16).scale(1, 1, 0.9), [0, 0.38, 0], FULL, CLOTH)],
  mantle: () => [piece(ball(0.42, [1.12, 0.42, 0.95], [14, 7]), [0, 1.12, -0.02], 0x8a7a66, { worn: 2.4 })],
  chain: () => [piece(ring(0.27, 0.032), [0, 0.98, 0.17], BRASS, { turn: [-0.5, 0, 0], worn: 0.5 }), piece(post(0.075, 0.075, 0.03, 12), [0, 0.8, 0.41], BRASS, { turn: [Math.PI / 2, 0, 0] })],
  satchel: () => [piece(block(0.3, 0.28, 0.14), [0.38, 0.6, 0.06], LEATHER), piece(sash(), [0.02, 0.86, 0], LEATHER, { worn: 0.4 })],
  backpack: () => [piece(block(0.46, 0.5, 0.28), [0, 0.86, -0.42], LEATHER), piece(post(0.1, 0.1, 0.56), [0, 1.17, -0.42], PALE, { turn: [0, 0, Math.PI / 2] })],
  sack: () => [piece(ball(0.36, [0.95, 1.15, 0.8], [12, 9]), [0.1, 1.08, -0.46], STRAW, { worn: 2 }), piece(post(0.07, 0.12, 0.16), [0.02, 1.48, -0.32], STRAW)],
  quiver: () => [piece(post(0.1, 0.085, 0.6), [0.12, 1, -0.4], LEATHER, { turn: [0, 0, 0.35] }), ...[0, 1, 2].map((arrow) => piece(cone(0.035, 0.16, 4), [0.02 + arrow * 0.05 - 0.06, 1.36 + arrow * 0.03, -0.4], 0xc8c0a8))],
  rope: () => [piece(sash(2), [0.02, 0.88, 0], STRAW, { worn: 0.6 }), piece(sash(2), [0.05, 0.8, 0], STRAW, { worn: 0.6 })],
};

const shaft = (length, below = 0.35, radius = 0.032) => piece(post(radius, radius * 1.1, length, 7), [0, length / 2 - below, 0], WOOD, { worn: 0.5 });
/** A handled basket and what is in it. */
const carried = (fill) => [piece(post(0.24, 0.18, 0.24, 12), [0, -0.24, 0], STRAW), piece(ring(0.2, 0.02, 12), [0, -0.1, 0], STRAW), ...fill];

/** In the hand. */
export const TOOLS = {
  hammer: () => [shaft(0.62, 0.12), piece(block(0.34, 0.18, 0.18), [0, 0.46, 0], IRON)],
  pick: () => [shaft(1.1, 0.3), piece(new THREE.TorusGeometry(0.62, 0.045, 5, 12, 1.25), [0, 0.1, 0], IRON, { turn: [0, 0, Math.PI / 2 - 0.625] })],
  spade: () => [shaft(1.3, 0.75), piece(block(0.26, 0.34, 0.04), [0, -0.85, 0], IRON)],
  wrench: () => [piece(post(0.04, 0.045, 0.55, 7), [0, 0.14, 0], IRON), piece(ring(0.1, 0.04, 8), [0, 0.48, 0], IRON)],
  spear: () => [shaft(2.5, 0.75), piece(cone(0.085, 0.36, 4), [0, 1.9, 0], IRON)],
  harpoon: () => [shaft(2.3, 0.7), piece(cone(0.06, 0.32, 4), [0, 1.74, 0], IRON), ...both((side) => [piece(cone(0.035, 0.16, 4), [side * 0.06, 1.6, 0], IRON, { turn: [0, 0, side * 2.5] })])],
  cane: () => [shaft(1.25, 0.68, 0.028), piece(ball(0.07, [1, 0.9, 1], [8, 6]), [0, 0.58, 0], BRASS)],
  crook: () => [shaft(2, 0.72), piece(new THREE.TorusGeometry(0.17, 0.034, 6, 12, Math.PI * 1.4), [0.16, 1.3, 0], WOOD, { turn: [0, 0, -0.5] })],
  quill: () => [piece(cone(0.03, 0.42, 4).scale(1, 1, 0.3), [0, 0.18, 0], 0xe0dccf, { turn: [0.3, 0, 0.3] })],
  lantern: () => [piece(ring(0.06, 0.012, 8), [0, -0.06, 0], IRON), piece(post(0.1, 0.12, 0.24, 6), [0, -0.24, 0], 0xffd890, { worn: 0 }), piece(cone(0.14, 0.1, 6), [0, -0.09, 0], IRON), piece(post(0.14, 0.14, 0.04, 6), [0, -0.37, 0], IRON)],
  censer: () => [piece(post(0.008, 0.008, 0.5, 4), [0, -0.25, 0], BRASS), piece(ball(0.12, [1, 0.8, 1]), [0, -0.54, 0], BRASS), piece(ball(0.05), [0, -0.43, 0], 0xa8d4ff, { worn: 0 })],
  basket: () => carried([0, 1, 2, 3].map((loaf) => piece(ball(0.09, [1.2, 0.8, 1], [8, 5]), [Math.cos(loaf * 1.6) * 0.1, -0.1, Math.sin(loaf * 1.6) * 0.1], loaf % 2 ? 0xb07a3c : 0x8a9a4c))),
  mushrooms: () => carried([0, 1, 2, 3].flatMap((cap) => [piece(new THREE.SphereGeometry(0.1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), [Math.cos(cap * 1.6) * 0.11, -0.08 + cap * 0.02, Math.sin(cap * 1.6) * 0.11], cap % 2 ? 0x63c6a4 : 0x8a7ab0)])),
  silk: () => [0, 1, 2].map((bolt) => piece(post(0.07, 0.07, 0.5), [bolt * 0.12 - 0.12, -0.02 + (bolt === 1 ? 0.11 : 0), 0.08], bolt === 1 ? 0xd8d0ea : 0x9a86c4, { turn: [Math.PI / 2, 0, 0] })),
  lyre: () => [piece(new THREE.TorusGeometry(0.2, 0.03, 6, 14, Math.PI * 1.3), [0, 0.12, 0.1], WOOD, { turn: [0, 0, Math.PI * 0.85] }), piece(block(0.3, 0.04, 0.04), [0, 0.34, 0.1], WOOD), ...[-0.07, 0, 0.07].map((x) => piece(post(0.006, 0.006, 0.36, 4), [x, 0.14, 0.1], PALE, { worn: 0 }))],
};

/** A weaver's hind body and eight legs, hung from the hips. Each leg goes with one of the two feet. */
export function rakhnidBody() {
  const body = [piece(ball(0.46, [0.9, 0.8, 1.25], [14, 10]), [0, 0.62, -0.72], FULL, SKIN), piece(ball(0.3, [1, 0.75, 1.1]), [0, 0.52, -0.14], FULL, SKIN), piece(ball(0.2, [1, 0.4, 1.6]), [0, 0.96, -0.8], FULL, CLOTH)];
  const legs = { left: [], right: [] };
  for (const side of [-1, 1]) for (let row = 0; row < 4; row += 1) {
    const away = [0.9, 0.35, -0.35, -0.95][row], hip = new THREE.Vector3(side * 0.22, 0.52, -0.16 - row * 0.08);
    const knee = new THREE.Vector3(side * (0.75 + (row % 3 ? 0.08 : 0)), 0.98, hip.z + away * 0.55), foot = new THREE.Vector3(side * 1.16, 0.02, hip.z + away * 1.05);
    const set = legs[(row + (side < 0 ? 0 : 1)) % 2 ? 'left' : 'right'];
    for (const [from, to, wide] of [[hip, knee, 0.075], [knee, foot, 0.05]]) {
      const along = to.clone().sub(from), bone = post(wide * 0.8, wide, along.length(), 7).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()));
      set.push(piece(bone, from.clone().add(to).multiplyScalar(0.5).toArray(), FULL, SKIN));
    }
  }
  return { body, legs };
}

/** A serpent's coils in place of legs. */
export function serpentBody() {
  const path = new THREE.CatmullRomCurve3([[0, 0.7, 0], [0, 0.34, 0.06], [0.12, 0.16, -0.12], [0.34, 0.13, -0.4], [0.05, 0.12, -0.78], [-0.4, 0.1, -0.7], [-0.5, 0.08, -1.1], [-0.2, 0.05, -1.5]].map((point) => new THREE.Vector3(...point)));
  const tail = new THREE.TubeGeometry(path, 40, 0.24, 10), { position } = tail.attributes, centre = new THREE.Vector3();
  for (let index = 0; index < position.count; index += 1) {
    const along = Math.floor(index / 11) / 40;
    path.getPointAt(Math.min(1, along), centre);
    const thin = 1.1 - along ** 1.6;
    position.setXYZ(index, centre.x + (position.getX(index) - centre.x) * thin, centre.y + (position.getY(index) - centre.y) * thin, centre.z + (position.getZ(index) - centre.z) * thin);
  }
  tail.computeVertexNormals();
  return { body: [piece(tail, [0, 0, 0], FULL, SKIN)], legs: { left: [], right: [] } };
}
