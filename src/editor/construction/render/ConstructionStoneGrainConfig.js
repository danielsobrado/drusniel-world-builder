/**
 * The scanned stone-grain texture, shared by
 * `scripts/prepare-construction-textures.mjs`, which bakes it to these
 * statistics, and `ConstructionStoneGrain.js`, which divides the means back out
 * so grain only redistributes a stone's brightness and roughness.
 *
 * Packed RGB: R albedo brightness, G height, B roughness.
 */
export const STONE_GRAIN_URL = '/assets/textures/construction/stone-grain.webp';

/** Mean of the R (brightness) and B (roughness) channels after baking. */
export const STONE_GRAIN_MEAN = 0.6;

/** Standard deviation the R and B channels are baked to around that mean. */
export const STONE_GRAIN_CONTRAST = 0.12;

/** World metres one tile covers: 0.7 of the scan's real 1.23 m, the size that read right on 39 cm blocks. */
export const STONE_GRAIN_METRES = 0.86;
