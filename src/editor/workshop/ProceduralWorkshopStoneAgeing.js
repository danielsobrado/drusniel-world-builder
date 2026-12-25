import { chipOf, hasLostFace, weathered } from '../world/settlements/ruins/weathering.js';
import { BufferAttribute } from 'three/webgpu';
import { createRandom, mixSeed } from './ProceduralRandom.js';

/**
 * What the years did to a standing wall, by the rules the ruins are aged by (settlements/ruins/weathering.js) but for a
 * place still kept up: some stones have lost a corner, a few their face, and damp, run-off and stains colour them.
 * Only looks: a stone keeps its place, and its share depends on nothing but its own index.
 */

/** Share of stones chipped at full weathering; a ruin has 0.42. */
const CHIPPED = 0.8;
/** Most of a stone's length and height one lost corner takes, and the least height that shows one: a thin course only splinters. */
const CHIP_MOST = Object.freeze([0.2, 0.36]), CHIP_LEAST_HEIGHT = 0.17;
/** Share of a ruin's lost faces that a wall in use still shows, at full weathering. */
const LOST_SHARE = 2;
/** How far a stone without its face stands back: short of the mortar behind it, metres. */
export const LOST_FACE = 0.07;
const LOST_TONE = 0.66;
/** How much darker one stone may be than the next; and the share from a darker or an earthier bed, with their tones. */
const UNEVEN = 0.3, ODD = 0.2, ODD_TONES = Object.freeze([[0.7, 0.7, 0.72], [0.9, 0.78, 0.6], [0.78, 0.8, 0.7]]);
/** Dirt washed down from the parapet: how far it runs, how dark it is, and metres from one run to the next. */
const RUN_LENGTH = 4.2, RUN_DEPTH = 0.62, RUN_SPACING = 1.1;
/** Mud and splash at a wall's foot: how high, and the colour it draws the stone to. */
const SPLASH = 1.3, SPLASH_TONE = Object.freeze([0.72, 0.64, 0.5]);
const WHITE = Object.freeze([1, 1, 1]);
const SEED = 0x2f6b1d;

/** How much dirt runs down at `u`, 0..1: some places drip and others stay dry. */
function runOff(seed, u) {
  const at = u / RUN_SPACING, cell = Math.floor(at), t = at - cell, ease = t * t * (3 - 2 * t);
  const drip = (index) => createRandom(mixSeed(seed ^ 0x71c3, index + 4096))();
  return drip(cell) * (1 - ease) + drip(cell + 1) * ease;
}

/** The colour dirt, damp and the stone's own bed give it, over what the ruins' rule says. */
function soiled(tone, { seed, u, v, height, amount }, random) {
  const below = height - v, down = Math.max(0, 1 - below / RUN_LENGTH) * Math.min(1, below / 0.5);
  const run = 1 - RUN_DEPTH * runOff(seed, u) * down;
  const splash = Math.min(1, 1.6 * amount + 0.3) * Math.max(0, 1 - v / (SPLASH * (0.6 + random() * 0.8)));
  const odd = random() < ODD ? ODD_TONES[Math.floor(random() * ODD_TONES.length)] : WHITE;
  const shade = run * (1 - UNEVEN * random());
  return tone.map((channel, index) => channel * odd[index] * shade * (1 + (SPLASH_TONE[index] - 1) * splash));
}

/**
 * @param {object} recipe
 * @param {{ height?: number, openings?: object[] }} [wall] the wall's top and its openings along its face
 * @returns {?(stone: { index: number, width: number, height: number, u?: number, v?: number, face?: boolean })
 *   => { chip: ?{ corner: number, cut: number[] }, recess: number, tone: number[] }} null for a wall that is not weathered
 */
export function createStoneAgeing(recipe, { height = recipe.height, openings = [] } = {}) {
  const amount = Math.max(0, Math.min(1, recipe.weathering ?? 0));
  if (amount === 0) return null;
  const wall = {
    top: () => height,
    openings: openings.filter(({ door }) => !door).map(({ centerX, bottom, width }) => ({ kind: 'window', u: centerX, v: bottom, width })),
  };
  return ({ index, width, height: tall, u = 0, v = height, face = false }) => {
    const random = createRandom(mixSeed(recipe.seed ^ SEED, index));
    const chip = tall >= CHIP_LEAST_HEIGHT && random() < CHIPPED * amount ? chipOf(random, [width, tall], 1) : null;
    if (chip) chip.cut = chip.cut.map((cut, axis) => Math.min(cut, CHIP_MOST[axis]));
    const lost = face && random() < LOST_SHARE * amount && hasLostFace(random);
    const tone = soiled(weathered(WHITE, wall, u, v, random), { seed: recipe.seed, u, v, height, amount }, random);
    return { chip: lost ? null : chip, recess: lost ? LOST_FACE : 0, tone: lost ? tone.map((channel) => channel * LOST_TONE) : tone };
  };
}

/** The four corners of a stone with one of them broken off. */
export function chippedCorners(corners, chip, [width, height]) {
  if (!chip) return corners;
  return corners.map(([x, y], corner) => (corner === chip.corner
    ? [x - Math.sign(x) * chip.cut[0] * width, y - Math.sign(y) * chip.cut[1] * height] : [x, y]));
}

/** Multiplies a stone's baked vertex colours by its tone. */
export function toneStone(geometry, tone) {
  const { array } = geometry.getAttribute('color');
  for (let offset = 0; offset < array.length; offset += 1) array[offset] = Math.min(1, array[offset] * tone[offset % 3]);
  return geometry;
}

/** The colour of the mortar deep in a joint, against the stone round it: damp, shaded and dirty. */
const JOINT_TONE = Object.freeze([0.5, 0.47, 0.42]);

/** Darkens a wall's core where it shows between the stones; the top and the vault of a passage lie open and stay. */
export function shadedCore(geometry) {
  const normal = geometry.getAttribute('normal'), colors = new Float32Array(normal.count * 3);
  for (let vertex = 0; vertex < normal.count; vertex += 1) {
    colors.set(Math.abs(normal.getY(vertex)) > 0.5 ? WHITE : JOINT_TONE, vertex * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}
