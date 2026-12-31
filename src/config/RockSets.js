/** The set whose painted stones are joined by the shapes that the game fractures itself. */
const FRACTURED_SET = 'authored';

/**
 * Places one of the two sets of `assets.rockVariants`. Rows of the other stay listed but stand nowhere, so a palette
 * saved with one of them still loads. Rows without a set, such as a rock the user added, are left alone.
 */
export function placeRockSet(surface, chosen) {
  surface.assets.rockVariants = surface.assets.rockVariants.map(row => (
    row.set === undefined || row.set === chosen ? row : { ...row, tileIds: [], fallback: false }));
  surface.rocks.fractured = chosen === FRACTURED_SET;
}
