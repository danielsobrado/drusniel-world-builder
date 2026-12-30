import { LabError } from '../../../../labs/LabError.js';
import { createLabMesh } from '../../../../labs/labMesh.js';
import { stones } from '../../../../labs/stones.js';
import { WORKSHOP_VERSION } from '../../../workshop/workshopVersion.generated.js';
import { buildingRecipe } from '../SettlementBuildingCatalog.js';
import { isStoneKind } from '../SettlementStones.js';
import { buildRecipeMeshData } from './SettlementMeshData.js';
import { buildRockMeshData, buildStoneMeshData, rockPackOf } from './SettlementStoneMesh.js';

/** The archetype of a loose stone's recipe. No building has it. */
const LOOSE_STONE = 'loose-stone';
/** The archetype of a large rock's, from a rock pack. */
const ROCK_PACK = 'rock-pack';

/**
 * Our own building generator as a lab, until the House Lab replaces it: the pooled variants of the towns, and their
 * loose stones, which are dressed in the workshop's palettes. The recipe is the finished one, so that everything that
 * decides a mesh is in its key: a change to the catalogue or to a style cannot bring back an older house.
 *
 * @type {import('../../../../labs/contract.d.ts').LabGenerator<{ style: object, kind: string, variant: number, architecture?: ?object, rockPacks?: boolean }, object>}
 */
export const settlementGenerator = Object.freeze({
  id: 'workshop',
  generatorVersion: WORKSHOP_VERSION,
  tiers: Object.freeze({ near: 'near', middle: 'near', far: 'far' }),

  normalize({ style, kind, variant, architecture = null, rockPacks = false } = {}) {
    if (isStoneKind(kind)) {
      const stone = { archetype: LOOSE_STONE, style: style?.style ?? null, kind, variant }, pack = rockPacks && rockPackOf(stone, kind);
      return pack ? { ...stone, archetype: ROCK_PACK, pack, version: stones.generatorVersion } : stone;
    }
    try {
      return buildingRecipe(style, kind, variant, { architecture });
    } catch (error) {
      throw new LabError('invalid_recipe', 'workshop', `There is no ${kind} number ${variant}: ${error.message}`, { cause: error });
    }
  },

  /** A stone is made faster than it is read. */
  keeps: ({ archetype }) => archetype !== LOOSE_STONE,

  /** `far` is left out where nothing simpler can stand in for the building. `near` says so, and what became of it. */
  generate(recipe, { levels }) {
    if (recipe.archetype === ROCK_PACK) return buildRockMeshData(recipe, recipe.kind, recipe.variant, recipe.pack).then(({ data }) => this.meshesOf(data, levels));
    const { data } = recipe.archetype === LOOSE_STONE ? buildStoneMeshData(recipe, recipe.kind, recipe.variant) : buildRecipeMeshData(recipe);
    return this.meshesOf(data, levels);
  },

  meshesOf({ archetype, near, far, houseLod }, levels) {
    const wanted = new Set(levels.map((level) => this.tiers[level])), meshes = [];
    if (wanted.has('near')) meshes.push({ ...createLabMesh('near', near), meta: { archetype, houseLod } });
    if (wanted.has('far') && far) meshes.push(createLabMesh('far', far));
    return meshes;
  },
});
