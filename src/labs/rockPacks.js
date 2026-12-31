import { bakeRockPack, readRockPack, unpackTriangles } from '@drusniel/procedural-stone/pack';
import { createRockRecipe } from '@drusniel/procedural-stone/presets';
import { LabError } from './LabError.js';

/** Mean tone of the small loose stones, and the share of a pack's occlusion that they would call a cavity. */
const LOOSE_STONE = Object.freeze({ tone: 0.78, cavity: 0.4 });
/** Moss in a pack is a share of this span; bare stone lies below zero. */
const MOSS_SPAN = Object.freeze([-6, 2]);
const LUMINANCE = Object.freeze([0.2126, 0.7152, 0.0722]);

/** Numbers of one packed attribute as shares, without the gaps between its vertices. */
function sharesOf({ array, width, stride, normalized }, count) {
  const most = normalized ? 2 ** (array.BYTES_PER_ELEMENT * 8 - (array instanceof Int8Array ? 1 : 0)) - 1 : 1;
  const shares = new Float32Array(count * width);
  for (let vertex = 0; vertex < count; vertex += 1) {
    for (let axis = 0; axis < width; axis += 1) shares[vertex * width + axis] = array[vertex * stride + axis] / most;
  }
  return shares;
}

function rockOf(mesh) {
  const { count, attributes } = mesh, { positions, indices } = unpackTriangles(mesh);
  const normals = sharesOf({ ...attributes.NORMAL, width: 3 }, count), colors = sharesOf(attributes.COLOR_0, count), covers = sharesOf(attributes._COVER, count);
  const tones = new Float32Array(count), cavities = new Float32Array(count), mosses = new Float32Array(count);
  let mean = 0;
  for (let vertex = 0; vertex < count; vertex += 1) {
    tones[vertex] = LUMINANCE.reduce((sum, weight, channel) => sum + weight * colors[vertex * 4 + channel], 0);
    mean += tones[vertex] / count;
    cavities[vertex] = colors[vertex * 4 + 3] * LOOSE_STONE.cavity;
    mosses[vertex] = Math.min(1, Math.max(0, MOSS_SPAN[0] + covers[vertex * 2] * (MOSS_SPAN[1] - MOSS_SPAN[0])));
  }
  // The colour is the town's to choose; the pack says only where the stone is lighter or darker than itself.
  for (let vertex = 0; vertex < count; vertex += 1) tones[vertex] = Math.min(1, tones[vertex] / mean * LOOSE_STONE.tone);
  return { positions, normals, tones, cavities, mosses, index: indices };
}

/**
 * A large rock of the Stone Lab in all its levels, nearest first, each with the metres it is off the nearest one. The
 * attributes are those of `stones.js`. Takes a quarter to three quarters of a second, so ask for it on a lab thread.
 *
 * @param {{ preset: string, seed: number, archetype?: string }} recipe `preset` is one of a single rock; `archetype`
 *   gives its stages another shape
 */
export async function bakeRock({ preset, seed, archetype }) {
  let recipe;
  try {
    const { archetype: own, ...stages } = createRockRecipe(preset);
    recipe = { ...stages, archetype: archetype ?? own, seed };
  } catch (error) {
    throw new LabError('invalid_recipe', 'stones', error.message, { cause: error });
  }
  const { info, levels } = await readRockPack(await bakeRockPack(recipe));
  if (levels.some((bodies) => bodies.length !== 1)) throw new LabError('invalid_recipe', 'stones', `${preset} is not a single rock.`);
  return levels.map(([mesh], level) => ({ ...rockOf(mesh), error: info.levels[level].error }));
}
