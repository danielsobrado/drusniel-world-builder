/**
 * What stands on each kind of place and where it would like to stand, in the place's own frame:
 * [x, z] metres from its middle. A town's city asks its floor for each of them (furnishCavern).
 */

const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, index) => from + index * step);
const HOUSE_STEP = 7.4, GROWTH_STEP = 8;

/** Crystals either side of the tunnel's mouth and of the first bridge, and growth at the edge. */
export const LEDGE = Object.freeze({
  crystals: () => [[-5.5, 4, 1.1], [5.5, 4, 1.1], [-3.6, -6.5, 0.9], [3.6, -6.5, 0.9]].map(([x, z, size]) => ({ x, z, size })),
  growth: () => [{ x: -6.4, z: -4 }, { x: 6.4, z: -4 }],
});

const BED_ROWS = [-5.4, -0.8, 3.8];
/** The fungus beds, row by row from the aqueduct; the first row leaves its last place to the water. */
export const bedsIn = rows => BED_ROWS.slice(0, rows).flatMap((z, row) => range(-19, 19, 7.6).filter((_, index) => row || index < 5).map(x => ({ x, z })));

/** Each district: what is built into it, as [x, z, radius], and what it would like besides. */
export const DISTRICTS = Object.freeze({
  homes: {
    built: () => [],
    houses: ({ halfLength }) => range(5 - halfLength, halfLength - 5, HOUSE_STEP),
    houseAt: z => ({ x: -5.4, z }),
    /** At the edge, between the houses of every other pair. */
    crystals: ({ at, halfLength }) => DISTRICTS.homes.houses({ halfLength }).filter(z => Math.round(at.z + z) % 2)
      .map(z => ({ x: 7, z: z + 3.6, size: 0.8, power: 1.8, beside: z })),
    growth: ({ halfLength }) => range(7 - halfLength, halfLength - 7, GROWTH_STEP).map(z => ({ x: 6.8, z })),
  },
  compound: {
    built: () => [...range(-20, 7, 0.9).map(z => [-3.5, z, 0.7]), [-3.5, 11.6, 1.4], ...[-15, 3].map(z => [3.6, z, 3.5]), [10, -6, 3], [4.1, -12.5, 2.4], [4.1, 0.5, 2.4]],
    crystals: () => [[-5.6, 9, 1, 2.4], [-5.6, 14.4, 1, 2.4], [-6.5, -14, 0.8, 1.8], [3.9, -6, 0.9, 2]].map(([x, z, size, power]) => ({ x, z, size, power })),
    growth: () => range(-18, 6, GROWTH_STEP).map(z => ({ x: -6.6, z })),
  },
  beds: {
    built: ({ rows }) => bedsIn(rows).flatMap(({ x, z }) => [[x - 1.6, z, 1.3], [x + 1.6, z, 1.3]]),
    crystals: () => [[-21, 6.5], [12, 6.8]].map(([x, z]) => ({ x, z, size: 0.8, power: 1.6 })),
    growth: () => [],
  },
});

/** Veil parasols among the beds: place and size. */
export const PARASOLS = Object.freeze([[-13.5, -3.5, 1.15], [13.5, -3.5, 1.1]].map(([x, z, size]) => ({ x, z, size })));

/** A place with all it would like to have, whether or not it has the room. */
export function dressed(district) {
  const { houses, crystals, growth } = DISTRICTS[district.role];
  return { ...district, ...(houses ? { houses: houses(district) } : {}), crystals: crystals(district), growth: growth(district) };
}
