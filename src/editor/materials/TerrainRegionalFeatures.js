import { waterFieldHasCoverage } from '../water/WaterField.js';

export const TERRAIN_FEATURES = Object.freeze({ WATER: 1, GRASS: 2, ARID: 4, GLACIER: 8 });
export const FULL_TERRAIN_FEATURES = 15;

/** Unknown fields keep the expensive graph. Climate-dependent snow and rain stay universal. */
export function terrainRegionalFeatures(page, config, wet) {
  const F = TERRAIN_FEATURES;
  if (!page?.tiles?.length) return FULL_TERRAIN_FEATURES;
  let features = wet ? F.WATER : 0;
  const mask = page.surfaceMaskPixels;
  if (!mask || mask.length !== page.tiles.length * 4) features |= F.GRASS;
  else for (let i = 1; i < mask.length; i += 4) {
    if (mask[i] > 0) { features |= F.GRASS; break; }
  }
  const arid = config.biomeLooks?.arid ?? { sand: [1], mineral: [2] };
  const aridIds = new Set([...(arid.sand ?? []), ...(arid.mineral ?? [])]);
  const glacier = config.biomeLooks?.glacier;
  if (page.hasAridEcotone) features |= F.ARID;
  for (const id of page.tiles) {
    if (aridIds.has(id)) features |= F.ARID;
    if (glacier?.[id] > 0) features |= F.GLACIER;
    if ((features & (F.ARID | F.GLACIER)) === (F.ARID | F.GLACIER)) break;
  }
  return features;
}

/** A slot's published page is immutable until its next commit, including in-place edits. */
export function terrainSlotRegionalProfile(slot, config) {
  const page = slot.page;
  const cached = slot.regionalProfile;
  if (cached?.page === page && cached.revision === page.revision && cached.config === config) return cached;
  const wet = !page.waterFieldPixels || waterFieldHasCoverage(page.waterFieldPixels);
  const features = terrainRegionalFeatures(page, config, wet);
  const profile = { page, revision: page.revision, config, wet, features };
  slot.regionalProfile = profile;
  return profile;
}
