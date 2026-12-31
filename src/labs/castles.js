import { GENERATOR_VERSION, generateHouseLevels, normalizeHouseRecipe } from '@drusniel/procedural-house';
import { CASTLE_ARCHETYPES } from './castleArchetypes.js';
import { LabError } from './LabError.js';
import { houseParts } from './houseParts.js';
import { createLabMesh } from './labMesh.js';

/** The corners, arches and lintels our own castles have. The library lays plain ones unless it is told. */
const STONEWORK = 'hewn';

/**
 * The walls, towers, gates, keeps and halls of the towns, from the House Lab. Its `street` has as many triangles as our
 * own near by, where its `near` has three times as many, and its `shell` is plain walls under the same battlements.
 *
 * @type {import('./contract.d.ts').LabGenerator<object, object>}
 */
export const castles = Object.freeze({
  id: 'castles',
  generatorVersion: `${GENERATOR_VERSION}:castles1`,
  tiers: Object.freeze({ near: 'street', middle: 'street', far: 'shell' }),

  /** @param {object} recipe a finished one (`buildingRecipe`) */
  normalize(recipe) {
    if (!CASTLE_ARCHETYPES.has(recipe?.archetype)) throw new LabError('invalid_recipe', 'castles', `The House Lab builds no castle of the kind ${recipe?.archetype}.`);
    try {
      return normalizeHouseRecipe({ ...recipe, stonework: STONEWORK });
    } catch (error) {
      throw new LabError('invalid_recipe', 'castles', error.message, { cause: error });
    }
  },

  generate(recipe, { levels }) {
    const wanted = new Map();
    for (const level of levels) if (!wanted.has(this.tiers[level])) wanted.set(this.tiers[level], level);
    const built = generateHouseLevels(recipe, [...wanted.keys()]);
    return [...wanted.values()].map((level, index) => {
      const mesh = createLabMesh(level, houseParts(built[index]));
      return level === 'near' ? { ...mesh, meta: { archetype: recipe.archetype, houseLod: null } } : mesh;
    });
  },
});
