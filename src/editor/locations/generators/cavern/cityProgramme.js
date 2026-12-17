const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const mix = ([a0, a1], [b0, b1], t) => [a0 + (b0 - a0) * t, a1 + (b1 - a1) * t];

/**
 * What a city has to hold, drawn from what the World Simulator says the town has: a house
 * stands for many dwellings, so the count grows with each doubling. Where any of it goes is
 * the plan's business (planCavern).
 *
 * @param {{ dwellings: Record<string, number>, businesses: Record<string, number> }} needs
 * @param {object} rules `town` of the archetype's params in instanced-locations.yaml
 */
export function cityProgramme({ dwellings, businesses }, rules) {
  const { homes, storeys, stallsPerDoubling, bedRows, boatsPerDoubling, crownFrom, hangingFrom } = rules;
  const total = Math.max(1, Object.values(dwellings).reduce((sum, count) => sum + count, 0));
  const doublings = count => Math.log2(Math.max(1, count));
  const has = (...kinds) => kinds.some(kind => businesses[kind] > 0);
  // Tenements and townhouses build upward; cottages do not.
  const height = clamp(((dwellings.tenement ?? 0) + (dwellings.townhouse ?? 0) * 0.5) / total / storeys.cityShare, 0, 1);
  return Object.freeze({
    houses: Math.round(clamp(homes.base + homes.perDoubling * doublings(total / homes.from), homes.min, homes.max)),
    storeys: mix(storeys.village, storeys.city, height),
    stalls: Math.round(clamp(doublings(businesses['market-stall'] ?? 0) * stallsPerDoubling, 2, 7)),
    bedRows: 1 + bedRows.filter(farms => (businesses.farm ?? 0) >= farms).length,
    boats: has('fishery') ? Math.round(clamp(doublings(businesses.fishery) * boatsPerDoubling, 1, 3)) : 0,
    compound: has('garrison', 'merchant-house'),
    // Great houses hang theirs from the roof, where a city is large enough to have them.
    hanging: has('garrison', 'merchant-house') ? hangingFrom.filter(dwellings => total >= dwellings).length : 0,
    temple: has('temple'),
    crown: total >= crownFrom || has('temple'),
  });
}
