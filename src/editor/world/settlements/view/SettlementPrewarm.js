import { placementDistrictKey } from './SettlementDistrictLod.js';

function compareCandidate(a, b) {
  return a.distance - b.distance || (a.placement.key < b.placement.key ? -1 : a.placement.key > b.placement.key ? 1 : 0);
}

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
    if (previous && distance >= previous.distance) continue;
    state.candidates.set(placement.key, { placement, distance });
    if (state.candidates.size > settings.prewarmRequests) {
      let worst = null;
      for (const candidate of state.candidates.values()) if (!worst || compareCandidate(candidate, worst) > 0) worst = candidate;
      state.candidates.delete(worst.placement.key);
    }
  }
  if (state.cursor < count) return false;
  const candidates = [...state.candidates.values()]
    .filter(({ placement }) => !(site.districtTargets?.size && site.districtTargets.has(placementDistrictKey(site, placement))))
    .map(({ placement }) => ({ placement, distance: Math.hypot(placement.x - focus.x, placement.z - focus.z) }))
    .filter(({ distance }) => distance <= settings.prewarmRadiusMetres)
    .sort(compareCandidate);
  for (const { placement, distance } of candidates.slice(0, settings.prewarmRequests)) request(placement, distance);
  site.variantsPrewarmed = true;
  site.prewarmState = null;
  return true;
}
