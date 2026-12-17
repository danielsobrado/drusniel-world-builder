import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { valueNoise3 } from '../gen/noise.js';

/**
 * Stand-ins for the dwarves of Stonehold until there are models of them: stout, bearded, and told apart by what they
 * wear and carry. Each is one geometry that looks down +z with its feet at the origin, with
 *  - `tint`  rgb, and whose colour it is: 0 its own, 1 the wearer's cloth, 2 the wearer's hair
 *  - `limb`  how far the vertex goes with the legs, the right arm and the left arm, and the height it turns about
 */

const OWN = 0, CLOTH = 1, HAIR = 2;
const HIP = 0.5, SHOULDER = 0.95;
const LEATHER = 0x5a3c26, BOOT = 0x33261d, SKIN = 0xb98262, IRON = 0x77787c, BRONZE = 0xa87a3c, WOOD = 0x6b4a2e, PALE = 0x9a8a70;
const BODY = [0, 0, 0, 0], leg = (side) => [side, 0, 0, HIP], RIGHT = [0, 1, 0, SHOULDER], LEFT = [0, 0, 1, SHOULDER];
/** Metres a vertex may lie off its true form, and how much darker stains make it. */
const UNEVEN = 0.012, STAIN = 0.4;

const ball = (radius, scale = [1, 1, 1], detail = [12, 8]) => new THREE.SphereGeometry(radius, ...detail).scale(...scale);
const post = (top, foot, height, sides = 10) => new THREE.CylinderGeometry(top, foot, height, sides, 2);
const block = (...size) => new THREE.BoxGeometry(...size, 2, 2, 2);

/** One piece: where it lies, how it is turned, whose colour it has and which limb it goes with. */
function piece(geometry, [x, y, z], colour, { turn = [0, 0, 0], of = OWN, limb = BODY, seed = 1 } = {}) {
  const made = geometry.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(x, y, z);
  const { position } = made.attributes, tints = [], limbs = [], own = new THREE.Color(colour);
  for (let index = 0; index < position.count; index += 1) {
    const at = [position.getX(index), position.getY(index), position.getZ(index)];
    const moved = at.map((value, axis) => value + (valueNoise3(at[0] * 14, at[1] * 14, at[2] * 14, seed + axis * 31) - 0.5) * 2 * UNEVEN);
    // Dirt gathers toward the ground.
    const stain = 1 - STAIN * valueNoise3(at[0] * 9, at[1] * 9, at[2] * 9, seed + 97) * (at[1] < 0.5 ? 1.4 : 1);
    position.setXYZ(index, ...moved);
    tints.push(own.r * stain, own.g * stain, own.b * stain, of);
    limbs.push(...limb);
  }
  made.deleteAttribute('uv');
  made.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 4));
  made.setAttribute('limb', new THREE.Float32BufferAttribute(limbs, 4));
  return made;
}

const WHITE = 0xffffff;

function body({ beard = true, skirt = false, sleeves = WHITE } = {}) {
  const parts = [
    piece(post(0.255, 0.31, 0.5, 14).scale(1, 1, 0.82), [0, 0.72, 0], WHITE, { of: CLOTH }),
    piece(ball(0.3, [1.06, 0.5, 0.8]), [0, 0.95, 0], WHITE, { of: CLOTH }),
    piece(post(0.315, 0.32, 0.075, 14).scale(1, 1, 0.84), [0, 0.62, 0], LEATHER),
    piece(block(0.1, 0.085, 0.03), [0, 0.62, 0.27], BRONZE),
    piece(post(0.1, 0.12, 0.1), [0, 1.04, 0.01], SKIN),
    piece(ball(0.15, [1, 1.08, 1.02]), [0, 1.17, 0.02], SKIN),
    piece(ball(0.04, [0.9, 1, 1.1], [6, 5]), [0, 1.155, 0.185], SKIN),
    ...[-1, 1].flatMap((side) => [
      piece(ball(0.018, [1, 1, 0.6], [6, 4]), [side * 0.055, 1.195, 0.16], 0x17120f),
      piece(block(0.075, 0.022, 0.03), [side * 0.058, 1.228, 0.16], WHITE, { of: HAIR, turn: [0, 0, side * -0.15] }),
    ]),
  ];
  for (const side of [-1, 1]) {
    const limb = side < 0 ? RIGHT : LEFT;
    parts.push(
      piece(post(0.1, 0.085, 0.36), [side * 0.13, 0.3, 0], 0x4a4038, { limb: leg(side) }),
      piece(post(0.1, 0.11, 0.2), [side * 0.13, 0.12, 0], BOOT, { limb: leg(side) }),
      piece(ball(0.11, [0.95, 0.62, 1.5]), [side * 0.13, 0.066, 0.055], BOOT, { limb: leg(side) }),
      piece(post(0.085, 0.075, 0.28), [side * 0.335, 0.83, 0], sleeves, { of: sleeves === WHITE ? CLOTH : OWN, limb, turn: [0, 0, side * 0.12] }),
      piece(post(0.07, 0.055, 0.22), [side * 0.36, 0.61, 0.03], sleeves === WHITE ? LEATHER : SKIN, { limb, turn: [-0.2, 0, 0] }),
      piece(ball(0.065, [0.9, 1.1, 1]), [side * 0.36, 0.49, 0.055], SKIN, { limb }),
    );
  }
  if (skirt) parts.push(piece(post(0.3, 0.37, 0.4, 14).scale(1, 1, 0.86), [0, 0.42, 0], WHITE, { of: CLOTH }));
  if (beard) {
    parts.push(
      piece(ball(0.145, [1, 0.72, 0.7]), [0, 1.09, 0.085], WHITE, { of: HAIR }),
      piece(post(0.125, 0.05, 0.3), [0, 0.95, 0.205], WHITE, { of: HAIR, turn: [0.12, 0, 0] }),
      piece(post(0.05, 0.05, 0.035), [0, 0.83, 0.2], BRONZE),
      piece(ball(0.045, [1, 1.2, 0.9], [8, 6]), [0, 0.79, 0.195], WHITE, { of: HAIR }),
    );
  }
  return parts;
}

const hair = () => piece(ball(0.163, [1.03, 1.02, 1.02]), [0, 1.2, -0.022], WHITE, { of: HAIR });
const cap = (colour, of = OWN) => piece(new THREE.SphereGeometry(0.175, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), [0, 1.215, 0.01], colour, { of });

/** What one carries in the right hand stands or lies about the hand. */
const inHand = (geometry, [x, y, z], colour, turn) => piece(geometry, [-0.36 + x, 0.5 + y, 0.07 + z], colour, { limb: RIGHT, turn });

const FIGURES = {
  guard: () => [
    ...body(), cap(IRON), piece(post(0.18, 0.18, 0.04, 14), [0, 1.215, 0.01], BRONZE), piece(block(0.03, 0.12, 0.02), [0, 1.175, 0.185], IRON),
    piece(post(0.265, 0.3, 0.32, 14).scale(1.03, 1, 0.88), [0, 0.8, 0], IRON), ...[-1, 1].map((side) => piece(ball(0.12, [1, 0.7, 1]), [side * 0.31, 0.97, 0], IRON)),
    inHand(post(0.018, 0.02, 1.75, 6), [0, 0.35, 0.02], WOOD), inHand(new THREE.ConeGeometry(0.045, 0.24, 4), [0, 1.33, 0.02], IRON),
    piece(post(0.26, 0.26, 0.04, 18), [0.45, 0.66, 0.08], BRONZE, { limb: LEFT, turn: [0, 0, Math.PI / 2] }), piece(ball(0.07), [0.48, 0.66, 0.08], IRON, { limb: LEFT }),
  ],
  smith: () => [
    ...body({ sleeves: SKIN }), hair(), piece(block(0.36, 0.62, 0.03), [0, 0.66, 0.262], LEATHER, { turn: [-0.05, 0, 0] }), piece(post(0.168, 0.168, 0.035, 14), [0, 1.24, 0], LEATHER),
    inHand(post(0.016, 0.018, 0.36, 6), [0, 0, 0.14], WOOD, [Math.PI / 2, 0, 0]), inHand(block(0.17, 0.095, 0.095), [0, 0, 0.31], IRON),
  ],
  trader: () => [
    ...body(), hair(), piece(post(0.12, 0.17, 0.13, 14), [0, 1.36, 0], WHITE, { of: CLOTH }), piece(post(0.27, 0.28, 0.025, 16), [0, 1.295, 0], WHITE, { of: CLOTH }),
    piece(block(0.22, 0.2, 0.1), [0.3, 0.55, -0.04], LEATHER), piece(block(0.05, 0.62, 0.02), [0.02, 0.84, 0.262], LEATHER, { turn: [0, 0, -0.75] }),
  ],
  miner: () => [
    ...body(), cap(PALE), piece(post(0.2, 0.205, 0.022, 14), [0, 1.215, 0.015], PALE), piece(post(0.035, 0.035, 0.05, 8), [0, 1.29, 0.17], BRONZE, { turn: [Math.PI / 2, 0, 0] }),
    piece(post(0.018, 0.02, 0.85, 6), [-0.19, 1, -0.17], WOOD, { turn: [-0.75, 0, 0.1] }), piece(block(0.035, 0.04, 0.5), [-0.23, 1.3, -0.46], IRON, { turn: [0.8, 0, 0] }),
    piece(block(0.34, 0.34, 0.18), [0.04, 0.78, -0.31], LEATHER),
  ],
  neighbour: () => [...body(), hair(), piece(post(0.29, 0.33, 0.2, 14).scale(1.04, 1, 0.86), [0, 0.52, 0], WHITE, { of: CLOTH })],
  neighbourWoman: () => [
    ...body({ beard: false, skirt: true }), hair(), piece(ball(0.09), [0, 1.3, -0.11], WHITE, { of: HAIR }),
    ...[-1, 1].map((side) => piece(post(0.042, 0.03, 0.36, 8), [side * 0.13, 1, 0.13], WHITE, { of: HAIR, turn: [0.14, 0, 0] })),
    piece(block(0.3, 0.42, 0.025), [0, 0.43, 0.29], PALE, { turn: [-0.1, 0, 0] }),
  ],
};

/** Who looks like what: any trade may have several looks, shared out by a person's seed. */
export const LOOKS = Object.freeze({ guard: ['guard'], smith: ['smith'], trader: ['trader'], miner: ['miner'], neighbour: ['neighbour', 'neighbourWoman'] });
const COATS = Object.freeze({
  guard: [0x5c2a24], smith: [0x6a5c4a, 0x554a40], trader: [0x3f5548, 0x6b3a2c, 0x6e5a2c], miner: [0x5b5348, 0x4a4a46, 0x6a5540],
  neighbour: [0x5a3a2c, 0x4a5a44, 0x3d4c60, 0x735c34, 0x62333a, 0x6c6254],
});
const HAIRS = Object.freeze([0x6b3a1c, 0x8a4a20, 0x3a2a20, 0x8a7a68, 0xa8763c, 0x4c3626]);

/** How one person looks, the same each time. */
export function lookOf({ trade, seed }) {
  const of = (list, salt) => list[Math.floor(seed / salt) % list.length];
  return { figure: of(LOOKS[trade], 1), cloth: of(COATS[trade], 7), hair: of(HAIRS, 61), height: 0.94 + (seed % 101) / 100 * 0.14 };
}

/** @param {string} figure a name from `LOOKS` */
export function dwarfGeometry(figure) {
  return mergeGeometries(FIGURES[figure]());
}
