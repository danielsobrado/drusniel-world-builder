import { placementDistrictKey } from './SettlementDistrictLod.js';

/** Scan in bounded slices, then warm the nearest unique variants only. */
export function advanceSettlementPrewarm(site, focus, settings, request) {
  if (!site.surfaces || !site.placements || site.variantsPrewarmed) return false;
  const state = site.prewarmState ??= { cursor: 0, candidates: new Map(), focus: { ...focus } };
  const count = site.plan?.buildings?.length ?? site.placements.length;
  const end = Math.min(count, state.cursor + settings.prewarmScanBatch);
  for (; state.cursor < end; state.cursor += 1) {
    const placement = site.placements[state.cursor];
    if (!placement || (site.districtTargets?.size && site.districtTargets.has(placementDistrictKey(site, placement)))) continue;
    const distance = Math.hypot(placement.x - state.focus.x, placement.z - state.focus.z);
    if (distance > settings.prewarmRadiusMetres) continue;
    const previous = state.candidates.get(placement.key);
    if (!previous || distance < previous.distance) state.candidates.set(placement.key, { placement, distance });
  }
  if (state.cursor < count) return false;
  const candidates = [...state.candidates.values()]
    .filter(({ placement }) => !(site.districtTargets?.size && site.districtTargets.has(placementDistrictKey(site, placement))))
    .map(({ placement }) => ({ placement, distance: Math.hypot(placement.x - focus.x, placement.z - focus.z) }))
    .filter(({ distance }) => distance <= settings.prewarmRadiusMetres)
    .sort((a, b) => a.distance - b.distance || (a.placement.key < b.placement.key ? -1 : a.placement.key > b.placement.key ? 1 : 0));
  for (const { placement, distance } of candidates.slice(0, settings.prewarmRequests)) request(placement, distance);
  site.variantsPrewarmed = true;
  site.prewarmState = null;
  return true;
}
