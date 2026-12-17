const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const doublings = (count) => Math.log2(Math.max(1, count));

/**
 * What a hold has to contain, from what the World Simulator says its town has. A home stands for many dwellings.
 * @param {{ dwellings: Record<string, number>, businesses: Record<string, number> }} needs
 * @param {object} rules `hold` of the archetype's params in instanced-locations.yaml
 */
export function holdProgramme({ dwellings, businesses }, { homes, levels, forges, stalls }) {
  const total = Math.max(1, Object.values(dwellings).reduce((sum, count) => sum + count, 0));
  const some = (kinds) => kinds.reduce((sum, kind) => sum + (businesses[kind] ?? 0), 0);
  const count = Math.round(clamp(homes.base + homes.perDoubling * doublings(total / homes.from), homes.min, homes.max));
  return Object.freeze({
    homes: count,
    levels: 2 + levels.filter((least) => count >= least).length,
    forges: Math.round(clamp(doublings(some(forges.kinds)) * forges.perDoubling, 1, forges.max)),
    stalls: Math.round(clamp(doublings(businesses['market-stall'] ?? 0) * stalls.perDoubling, 2, stalls.max)),
  });
}
