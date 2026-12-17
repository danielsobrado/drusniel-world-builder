import { growCanopyHome } from '../grown/growCanopyHome.js';
import { growRootWorkshop } from '../grown/growRootWorkshop.js';
import { raiseRuin } from '../ruins/raiseRuin.js';

const GROWERS = Object.freeze({ canopyHome: growCanopyHome, rootWorkshop: growRootWorkshop });

/**
 * The mesh of one formed building (FormedKinds), as packed parts (SettlementMeshData).
 * @param {{ variant: string, form: number, seed: number }} recipe from buildingRecipe
 * @param {boolean} fine the near tier, or the reduced far one
 */
export const formBuilding = (recipe, fine) => (Object.hasOwn(GROWERS, recipe.variant)
  ? GROWERS[recipe.variant]({ seed: recipe.seed, fine })
  : raiseRuin(recipe, fine));
