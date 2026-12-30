import { LabError } from '../../../../labs/LabError.js';
import { createLabMesh } from '../../../../labs/labMesh.js';
import { WORKSHOP_VERSION } from '../../../workshop/workshopVersion.generated.js';
import { buildingRecipe } from '../SettlementBuildingCatalog.js';
import { isStoneKind } from '../SettlementStones.js';
import { buildRecipeMeshData } from './SettlementMeshData.js';
import { buildStoneMeshData } from './SettlementStoneMesh.js';

/** The archetype of a loose stone's recipe. No building has it. */
const LOOSE_STONE = 'loose-stone';

/**
 * Our own building generator as a lab, until the House Lab replaces it: the pooled variants of the towns, and their
 * loose stones, which are dressed in the workshop's palettes. The recipe is the finished one, so that everything that
 * decides a mesh is in its key: a change to the catalogue or to a style cannot bring back an older house.
 *
 * @type {import('../../../../labs/contract.d.ts').LabGenerator<{ style: object, kind: string, variant: number, architecture?: ?object }, object>}
 */
export const settlementGenerator = Object.freeze({
  id: 'workshop',
  generatorVersion: WORKSHOP_VERSION,
  tiers: Object.freeze({ near: 'near', middle: 'near', far: 'far' }),

  normalize({ style, kind, variant, architecture = null } = {}) {
    if (isStoneKind(kind)) return { archetype: LOOSE_STONE, style: style?.style ?? null, kind, variant };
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
    const { data: { archetype, near, far, houseLod } } = recipe.archetype === LOOSE_STONE
      ? buildStoneMeshData(recipe, recipe.kind, recipe.variant) : buildRecipeMeshData(recipe);
    const wanted = new Set(levels.map((level) => this.tiers[level])), meshes = [];
    if (wanted.has('near')) meshes.push({ ...createLabMesh('near', near), meta: { archetype, houseLod } });
    if (wanted.has('far') && far) meshes.push(createLabMesh('far', far));
    return meshes;
  },
});
