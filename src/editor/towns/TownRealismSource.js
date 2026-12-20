// Owns the town kit's P2 realism planes: built from the resolved visual profile, loaded
// on a town's approach, released with the kit on idle eviction. Off (null) whenever the
// profile turns surfaceDetail off or the config carries no P1/P2 tables.
import { resolveRecipeTable } from '../../render/realism/recipes/resolveRecipeTable.js';
import { RealismSurfaceLibrary } from '../../render/realism/surface/RealismSurfaceLibrary.js';
import { resolveSurfaceTable } from '../../render/realism/surface/resolveSurfaceTable.js';
import { createTownKitRealism } from './TownKitRealism.js';

export class TownRealismSource {
  /** @returns {TownRealismSource|null} */
  static fromTerrainView(terrainView, baseUrl, options = {}) {
    const profile = terrainView?.visualProfile;
    const parameters = terrainView?.stylizedConfig?.visualRealism?.source?.parameters;
    if (!profile?.features?.surfaceDetail || !parameters?.P1 || !parameters?.P2) return null;
    const recipes = resolveRecipeTable(parameters.P1);
    const table = resolveSurfaceTable(parameters.P2, recipes);
    return new TownRealismSource({ recipes, table, baseUrl, maxSurfaces: profile.limits.surfaces, ...options });
  }

  constructor({ recipes, table, baseUrl, maxSurfaces, fetch }) {
    this.recipes = recipes;
    this.table = table;
    this.options = { baseUrl, table, variants: table.townKitVariants, maxSurfaces, fetch };
    this.library = null;
    this.realism = null;
  }

  /** Begin loading (idempotent); new kit materials pick the planes up once resident. */
  request() {
    this.library ??= new RealismSurfaceLibrary(this.options);
    this.library.load().then((ready) => {
      if (ready && !this.realism) this.realism = createTownKitRealism(this.library, this.table, this.recipes);
    });
  }

  /** The realism a new near-tier kit material should build with, or null. */
  context() {
    return this.realism;
  }

  get status() {
    return { ready: Boolean(this.realism), reasons: [...(this.library?.reasons ?? [])],
      residentBytes: this.library?.residentBytes ?? 0 };
  }

  release() {
    this.library?.dispose();
    this.library = null;
    this.realism = null;
  }
}
