import { loadSurfaceBaker } from '../../../../labs/textures.js';

const ANISOTROPY = 16;

/**
 * Makes settlement surface sets from Procedural Texture Lab surface presets, in GPU memory.
 *
 * The runtime bakes through small passes that every preset of a family shares, one bake at a
 * time, so a town's second brick or paving costs no new shader. Nothing is downloaded, and
 * the tile repeats without a seam to hide.
 */
export class SettlementSurfaceBaker {
  constructor(renderer, { baker = null } = {}) {
    this.renderer = renderer;
    this.baker = baker;
  }

  /**
   * @param {string} name the set's name
   * @param {{ surface: string, tileMetres: number, size: number, repeat?: number,
   *   shape?: object, weather?: object }} set `shape` and `weather` override the preset's own
   * @param {() => void} assertCurrent throws once the set is no longer wanted
   */
  async bake(name, set, assertCurrent = () => {}) {
    const { backend } = this.renderer;
    const checkpoint = () => {
      assertCurrent();
      if (this.renderer._isDeviceLost || this.renderer.backend !== backend) {
        throw new Error(`Settlement surface ${name} lost its graphics device.`);
      }
    };
    const started = performance.now();
    const { SurfaceBaker, surfacePreset } = await loadSurfaceBaker();
    checkpoint();
    this.baker ??= new SurfaceBaker(this.renderer);
    const recipe = surfacePreset(set.surface);
    if (set.shape) recipe.shape = { ...recipe.shape, ...set.shape };
    if (set.weather) recipe.weather = { ...recipe.weather, ...set.weather };
    const surface = await this.baker.bake(recipe, {
      size: set.size, anisotropy: ANISOTROPY, checkpoint,
    });
    const { color, normal, arm } = surface;
    for (const map of [color, normal, arm]) {
      map.repeat.setScalar(set.repeat ?? 1);
      // These texels exist only on the GPU: no per-object clean-up may dispose them.
      map.userData.sharedSurface = true;
    }
    return Object.freeze({
      name,
      tileMetres: set.tileMetres,
      /** Wall-clock milliseconds generation took, compiles and queueing included. */
      generatedMs: performance.now() - started,
      color,
      normal,
      arm,
      dispose: () => surface.dispose(),
    });
  }

  dispose() {
    this.baker?.dispose();
  }
}
