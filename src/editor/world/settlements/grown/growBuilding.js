import { growCanopyHome } from './growCanopyHome.js';
import { growRootWorkshop } from './growRootWorkshop.js';

const GROWERS = Object.freeze({ canopyHome: growCanopyHome, rootWorkshop: growRootWorkshop });

/**
 * The mesh of one grown building, as packed parts (SettlementMeshData).
 * @param {{ variant: string, seed: number }} recipe from buildingRecipe
 * @param {boolean} fine the near tier, or the reduced far one
 */
export const growBuilding = ({ variant, seed }, fine) => GROWERS[variant]({ seed, fine });
