import { attribute, float, varying, vec3 } from 'three/tsl';
import { CHARACTER_MAX, NEUTRAL_CHARACTER } from './characterRule.js';

/**
 * A tree's character in one float, for the trunk's free morphology channel (y):
 * tree parts have no vertex buffer to spare. Three six-bit levels, stored as an
 * offset from the neutral code so that the identity morphology's 1 decodes to
 * exactly neutral: a trunk nobody described (a bake, a fixture) looks average.
 */
const LEVELS = 64;
const STEP = CHARACTER_MAX / (LEVELS - 1);
const encode = (values) => values.reduce((code, value, i) => (
  code + Math.min(LEVELS - 1, Math.max(0, Math.round(value / STEP))) * LEVELS ** i), 0);
const NEUTRAL_CODE = encode(NEUTRAL_CHARACTER);

export function packTrunkCharacter(values) {
  return 1 + encode(values) - NEUTRAL_CODE;
}

export function unpackTrunkCharacter(packed) {
  const code = Math.round(packed) - 1 + NEUTRAL_CODE;
  return [0, 1, 2].map((i) => (Math.floor(code / LEVELS ** i) % LEVELS) * STEP);
}

/** The same decode in TSL. */
export function unpackTrunkCharacterNode(packed) {
  const code = float(packed).add(0.5).floor().sub(1).add(NEUTRAL_CODE);
  const level = (i) => code.div(LEVELS ** i).floor().mod(LEVELS).mul(STEP);
  return vec3(level(0), level(1), level(2));
}

/** This instance's `[moss, lichen, dirt]`, decoded per vertex: interpolating the packed code would corrupt it. */
export function trunkCharacterNode() {
  return varying(unpackTrunkCharacterNode(attribute('instanceMorphology', 'vec3').y), 'vTrunkCharacter');
}
