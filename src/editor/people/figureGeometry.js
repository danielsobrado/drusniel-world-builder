import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROLE } from './PeopleParts.js';
import { CLOTHES, HEADWEAR, TOOLS, rakhnidBody, serpentBody } from './peopleForms.js';

/**
 * Puts a person together: the limbs and head of a CC0 kit, reshaped to a race's build, then what they wear and hold.
 * The result is one geometry looking down +z with its feet at the origin, one metre tall to the crown, with
 *  - `tint`  linear rgb and whose colour it is (ROLE)
 *  - `limb`  how far a vertex goes with the legs, the right arm and the left arm, and the height it turns about
 *  - `hinge` how far forward that is
 */

/** Joints of the CC0 body. */
const HIP = 0.5057, SHOULDER = 1.0932, NECK = 1.2278;
/** Where the crown of a bare head is. */
const CROWN = 2.24;
const FORMS = { rakhnid: rakhnidBody, serpent: serpentBody };
/** A shield's kit name; anything else held is in one of the two lists. */
const SHIELD = /Shield$/;
const COVERS = Object.freeze({ helmet: [], hood: [], widebrim: [], bearHood: [] });

/** @param {{ head: number, leg: number, torso: number, arm: number, width: number }} race */
function build(race) {
  const hip = HIP * race.leg, shoulder = hip + (SHOULDER - HIP) * race.torso, neck = hip + (NECK - HIP) * race.torso;
  const height = (y) => (y < HIP ? y * race.leg : hip + (y - HIP) * race.torso), size = 1 / (neck + (CROWN - NECK) * race.head);
  const depth = 0.5 + race.width / 2;
  return {
    size, hip: hip * size, shoulder: shoulder * size,
    body: ([x, y, z]) => [x * race.width, height(y), z * depth],
    head: ([x, y, z]) => [x * race.head, neck + (y - NECK) * race.head, z * race.head],
    arm: ([x, y, z]) => [x * race.width, shoulder + (y - SHOULDER) * race.arm * race.torso, z * depth],
  };
}

function reshape(geometry, shape) {
  const { position } = geometry.attributes;
  for (let index = 0; index < position.count; index += 1) position.setXYZ(index, ...shape([position.getX(index), position.getY(index), position.getZ(index)]));
  return geometry;
}

/**
 * @param {import('./PeopleParts.js').PeopleParts} parts
 * @param {object} race a row of `races` in config/mock-people.yaml
 * @param {object} outfit a row of `outfits`
 * @param {string} head whose face: a kit's name
 */
export function figureGeometry(parts, race, outfit, head) {
  const shape = build(race), made = [], form = FORMS[race.form]?.();
  const add = (geometry, limb) => {
    const { count } = geometry.attributes.position, limbs = new Float32Array(count * 4);
    for (let index = 0; index < count; index += 1) limbs.set(limb, index * 4);
    geometry.setAttribute('limb', new THREE.BufferAttribute(limbs, 4));
    geometry.setAttribute('hinge', new THREE.BufferAttribute(new Float32Array(count), 1));
    made.push(geometry);
  };
  const still = [0, 0, 0, 0], legs = { left: [1, 0, 0, shape.hip], right: [-1, 0, 0, shape.hip] }, arms = { right: [0, 1, 0, shape.shoulder], left: [0, 0, 1, shape.shoulder] };
  const kit = (name) => parts.geometry(`${outfit.body}.${name}`);

  add(reshape(kit('body'), shape.body), still);
  if (form) {
    for (const piece of form.body) add(reshape(piece, shape.body), still);
    for (const side of ['left', 'right']) for (const piece of form.legs[side]) add(reshape(piece, shape.body), legs[side]);
  } else {
    add(reshape(kit('legLeft'), shape.body), legs.left);
    add(reshape(kit('legRight'), shape.body), legs.right);
  }
  add(reshape(kit('armLeft'), shape.arm), arms.left);
  add(reshape(kit('armRight'), shape.arm), arms.right);

  // A hood is a head of its own; a hat or a helmet goes over one.
  add(reshape(parts.geometry(outfit.cover === 'hood' ? 'hood' : `${head}.head`), shape.head), still);
  if (outfit.cover && outfit.cover !== 'hood') {
    if (Object.hasOwn(COVERS, outfit.cover)) add(reshape(parts.geometry(outfit.cover), shape.head), still);
    else for (const piece of HEADWEAR[outfit.cover]()) add(reshape(piece, shape.head), still);
  }
  const covered = Boolean(outfit.cover);
  for (const name of [...(race.wear?.all ?? []), ...(race.wear?.[head] ?? []), ...(outfit.wear ?? [])]) {
    if (name === 'cape') add(reshape(kit('cape'), shape.body), still);
    else if (Object.hasOwn(CLOTHES, name)) for (const piece of CLOTHES[name]()) add(reshape(piece, shape.body), still);
    else if (!(covered && name === 'longHair')) for (const piece of HEADWEAR[name]()) add(reshape(piece, shape.head), still);
  }

  for (const [side, hand] of [['right', 'r'], ['left', 'l']]) {
    const name = outfit[side];
    if (!name) continue;
    const grip = parts.hand(SHIELD.test(name) ? 'l' : hand), at = new THREE.Vector3().setFromMatrixPosition(grip);
    const pieces = Object.hasOwn(TOOLS, name) ? TOOLS[name]() : [parts.geometry(name)];
    const place = shape.arm(at.toArray()), scale = 0.5 + race.width / 2;
    for (const piece of pieces) {
      // Our own tools stand upright in the hand; those of the kit lie in it as they were made to.
      if (!Object.hasOwn(TOOLS, name)) piece.applyMatrix4(grip.clone().setPosition(0, 0, 0));
      piece.scale(scale, scale, scale).translate(...place).computeBoundingBox();
    }
    // Short people hold long things higher, so that these end on the ground and not in it.
    const sunk = Math.min(0, ...pieces.map(({ boundingBox }) => boundingBox.min.y));
    for (const piece of pieces) add(piece.translate(0, -sunk, 0), arms[side]);
  }
  const whole = mergeGeometries(made.map((geometry) => { for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'tint', 'limb', 'hinge'].includes(name)) geometry.deleteAttribute(name); return geometry; }));
  if (!whole) throw new Error('A person could not be put together.');
  whole.scale(shape.size, shape.size, shape.size);
  if (outfit.metal) dyeMetal(whole, new THREE.Color(outfit.metal));
  return whole;
}

/** The `geometryOf` of a `Crowd` of people. */
export const figuresFrom = (parts) => ({ race, outfit, head }) => figureGeometry(parts, race, outfit, head);

/** Gives grey metal another colour, as of the blackened mail of the deep. */
function dyeMetal({ attributes: { tint } }, colour) {
  for (let index = 0; index < tint.count; index += 1) {
    const [r, g, b] = [tint.getX(index), tint.getY(index), tint.getZ(index)];
    if (tint.getW(index) !== ROLE.own || Math.max(r, g, b) - Math.min(r, g, b) > 0.16) continue;
    const bright = (r + g + b) / 3 * 2.2;
    tint.setXYZ(index, colour.r * bright, colour.g * bright, colour.b * bright);
  }
}
