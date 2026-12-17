import { growCanopyHome } from '../grown/growCanopyHome.js';
import { growRootWorkshop } from '../grown/growRootWorkshop.js';
import { CAMP } from '../lairs/campForms.js';
import { BEAST_DEN } from '../lairs/LairKinds.js';
import { pitchCamp } from '../lairs/pitchCamp.js';
import { raiseDen } from '../lairs/raiseDen.js';
import { raiseRuin } from '../ruins/raiseRuin.js';

const grown = (grow) => ({ seed }, fine) => grow({ seed, fine });
const MAKERS = Object.freeze({
  canopyHome: grown(growCanopyHome), rootWorkshop: grown(growRootWorkshop), [BEAST_DEN]: raiseDen,
  ...Object.fromEntries(Object.keys(CAMP).map((kind) => [kind, pitchCamp])),
});

/**
 * The mesh of one formed building (FormedKinds), as packed parts (SettlementMeshData).
 * @param {{ variant: string, form: number, seed: number }} recipe from buildingRecipe
 * @param {boolean} fine the near tier, or the reduced far one
 */
export const formBuilding = (recipe, fine) => (MAKERS[recipe.variant] ?? raiseRuin)(recipe, fine);
