import { solidFaces } from './solidFaces.js';
import { frame } from '../config/FrameArchitecture.js';
import { town } from '../config/VisualFinish.js';
import { GENERATOR_VERSION, generateHouseLevels, normalizeHouseRecipe } from '@drusniel/procedural-house';
import { LabError } from './LabError.js';
import { roofSnowBlanket } from '../editor/world/settlements/snow/roofSnowBlanket.js';
import { houseParts } from './houseParts.js';
import { createLabMesh } from './labMesh.js';

/** A dressing has to be named: without one the library lays corners of its own, which our towns do not have. */
const PLAIN_DRESSING = 'timber';

/**
 * The houses of the towns, from the House Lab. Our `far` starts at 84 m, where the library's own would already have lost
 * its window frames, so it takes the middle one.
 *
 * @type {import('./contract.d.ts').LabGenerator<object, object>}
 */
export const houses = Object.freeze({
  id: 'houses',
  generatorVersion: `${GENERATOR_VERSION}:faces3:${frame.street.minArea}:${frame.street.facesPerPart}:relief2:snow2:${town.maxStreetTriangles}:${town.controlDetail}`,
  tiers: Object.freeze({ near: 'street', middle: 'middle', far: 'middle' }),

  /** @param {object} recipe a finished one (`buildingRecipe`) */
  normalize(recipe) {
    if (recipe?.archetype !== 'house') throw new LabError('invalid_recipe', 'houses', `The House Lab builds no ${recipe?.archetype} for towns.`);
    try {
      return normalizeHouseRecipe({ ...recipe, dressing: recipe.dressing ?? PLAIN_DRESSING });
    } catch (error) {
      throw new LabError('invalid_recipe', 'houses', error.message, { cause: error });
    }
  },

  generate(recipe, { levels, options }) {
    const wanted = new Map();
    for (const level of levels) if (!wanted.has(this.tiers[level])) wanted.set(this.tiers[level], level);
    const built = generateHouseLevels(recipe, [...wanted.keys()]);
    const street = built.findIndex(mesh => mesh.level === 'street');
    if (recipe.detail > town.controlDetail && street >= 0 && built[street].stats.triangles > town.maxStreetTriangles) {
      // Middle is generated at detail 1 independently of street detail.
      [built[street]] = generateHouseLevels({ ...recipe, detail: town.controlDetail }, ['street']);
    }
    const meshes = [...wanted.values()].map((level, index) => {
      const parts = houseParts(built[index], options?.panes);
      // Far off the coat of SettlementSnow on the slates is enough.
      const snow = level === 'near' ? roofSnowBlanket(parts) : null;
      return createLabMesh(level, snow ? [...parts, snow] : parts);
    });
    const near = meshes.find(({ level }) => level === 'near'), far = meshes.find(({ level }) => level !== 'near');
    const houseLod = near && far ? { accepted: true, nearTriangles: near.triangles, farTriangles: far.triangles } : null;
    return meshes.map((mesh) => (mesh === near ? { ...mesh, meta: { archetype: recipe.archetype, houseLod, streetFaces: options?.streetCull ? mesh.parts.map(solidFaces) : null } } : mesh));
  },
});
