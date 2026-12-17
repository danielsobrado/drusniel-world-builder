import { CAMP } from './campForms.js';
import { DEN_VARIANTS, denForm, denSolids } from './denForm.js';

export const BEAST_DEN = 'beastDen';

/** The caves of beasts and the pieces of an outlaws' camp, as building kinds: their forms, and what is solid of them. */
export const LAIRS = Object.freeze({ [BEAST_DEN]: Object.freeze({ variants: DEN_VARIANTS, form: denForm, solids: denSolids }), ...CAMP });
