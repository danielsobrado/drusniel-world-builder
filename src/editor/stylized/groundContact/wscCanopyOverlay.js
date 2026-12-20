/**
 * A controlled canopy patch for the World Surface Context (vegetation response V10 fixture).
 *
 * One overlay at a time; none registered (the shipped game) costs one null check per built
 * texel. An overlay answers, at canonical XZ, the canopy coverage the texel takes in place of
 * the forest floor's (`coverageAt`, NaN where it does not apply) and the linear canopy colour
 * the V01 companion stores there (`paletteBytes`, a 256-entry RGB table as canopyFillPalette.js
 * builds). Registering or releasing one bumps `wscCanopyOverlayRevision`, which the field folds
 * into its rebuild version so no texel of the old canopy is reused.
 */
let overlay = null;
let revision = 0;

export function registerWscCanopyOverlay(next) {
  overlay = next;
  revision += 1;
  return () => {
    if (overlay !== next) return;
    overlay = null;
    revision += 1;
  };
}

export function wscCanopyOverlay() {
  return overlay;
}

export function wscCanopyOverlayRevision() {
  return revision;
}
