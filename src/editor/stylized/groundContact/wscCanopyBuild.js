import { buildCanopyFillPalette } from '../forest/canopyFillPalette.js';
import { vegetationResponseProvider } from '../forest/vegetationResponse.js';
import { WSC_CANOPY_BYTES, ensureWscCanopyTexture } from '../worldSurfaceContext/WscCanopyCompanion.js';

/**
 * The WSC field's share of the V01/V02 companion: a palette, one build buffer, and the
 * texture whose data doubles as the rebuild cache's reuse source (so a finished build is
 * published by the cache store). Null, with nothing allocated, unless a vegetation response
 * provider reads the companion. A palette revision change invalidates reuse.
 */
export function createWscCanopyBuild(config, rebuildCache) {
  if (!vegetationResponseProvider('canopyColourField')) return null;
  const palette = buildCanopyFillPalette(config?.biomeLooks ?? null);
  const texture = ensureWscCanopyTexture();
  rebuildCache.attachCanopy(texture.image.data, palette.revision);
  return { palette, texture, build: new Uint8Array(WSC_CANOPY_BYTES), bytes: WSC_CANOPY_BYTES };
}
