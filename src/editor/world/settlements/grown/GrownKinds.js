import { CANOPY_HOME, canopyHomeSolids } from './canopyHomeForm.js';
import { ROOT_WORKSHOP, rootWorkshopSolids } from './rootWorkshopForm.js';

/** Buildings a canopy people grows instead of building, as building kinds (FormedKinds): one form gives mesh and solids. */
export const GROWN = Object.freeze({
  canopyHome: Object.freeze({ variants: 1, form: () => CANOPY_HOME, solids: canopyHomeSolids }),
  rootWorkshop: Object.freeze({ variants: 1, form: () => ROOT_WORKSHOP, solids: rootWorkshopSolids }),
});

export const GROWN_KINDS = Object.freeze(Object.keys(GROWN));

export const isGrownKind = (kind) => Object.hasOwn(GROWN, kind);
