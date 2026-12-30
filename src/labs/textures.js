/**
 * The Texture Lab's runtime, which bakes on the GPU and so has no place in a worker. It is fetched when a town first
 * wants a generated surface, never at startup.
 */

/** Surface presets and the baker that draws them. */
export const loadSurfaceBaker = () => import('procedural-texture-lab/surface');

/** Layered `.ptl.json` recipes as node materials. */
export const loadProceduralMaterial = () => import('procedural-texture-lab');
