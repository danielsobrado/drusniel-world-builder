import { Vector3 } from 'three/webgpu';
import { resolveMeadowGrowth } from '../meadow/meadowGrowthProfiles.js';
import { seasonalPigmentCpu, setMeadowDay } from '../meadow/meadowSeasons.js';
import { buildCanopyFillPalette } from '../forest/canopyFillPalette.js';
import { vegetationResponseEnabled, vegetationResponseProvider } from '../forest/vegetationResponse.js';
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
  const field = { palette, texture, build: new Uint8Array(WSC_CANOPY_BYTES), bytes: WSC_CANOPY_BYTES };
  const meadow = config?.grass?.meadow;
  if (!vegetationResponseEnabled('V01') || !(meadow?.seasonDays > 0)) return field;

  const growth = resolveMeadowGrowth(meadow.growth);
  const season = new Vector3();
  let day = 0;
  // Update on calendar boundaries, including reverse seeks. Never compound an earlier tint.
  field.setDay = dayCount => {
    const next = Number.isFinite(dayCount) ? Math.floor(dayCount) : 0;
    if (day === next) return false;
    day = next;
    setMeadowDay(season, day, meadow.seasonDays);
    const updated = buildCanopyFillPalette(config.biomeLooks, {
      season: (rgb, id) => seasonalPigmentCpu(rgb, season, growth.profiles[growth.table[id]].form?.season ?? 0),
    });
    if (updated.revision === field.palette.revision) return false;
    field.palette = updated;
    rebuildCache.attachCanopy(texture.image.data, updated.revision);
    return true;
  };
  return field;
}
