/**
 * What outlaws put up and take down again: tents of hide, a fire, a fence of stakes and a lookout. The measures here give
 * both the mesh (pitchCamp) and the solids. Metres, in the workshop's frame: front toward +z.
 */
export const TENT = Object.freeze([
  { half: 1.75, deep: 2.3, ridge: 2.45, hide: 0 },
  { half: 2.15, deep: 2.9, ridge: 2.9, hide: 1 },
  { half: 1.6, deep: 2.1, ridge: 2.2, hide: 2 },
]);
export const FENCE = Object.freeze({ length: 6, stakes: 17, height: 2.5, thick: 0.15 });
export const LOOKOUT = Object.freeze({ half: 1.15, deck: 3.3, rail: 0.95, roof: 5.5, leg: 0.11 });
export const FIRE = Object.freeze({ ring: 0.72, pot: 1.15 });

const slab = (x, z, width, depth, height, y = 0) => ({ x, z, y, width, depth, height });

const KINDS = {
  banditTent: {
    variants: TENT.length,
    form: (variant) => { const { half, deep, ridge } = TENT[variant]; return { footprint: [half * 2 + 0.8, deep * 2 + 0.6], height: ridge + 0.4, entrance: { x: 0, z: deep, width: half * 1.1, height: ridge * 0.85 } }; },
    solids(variant) {
      const { half, deep, ridge } = TENT[variant];
      // Their sides lean: as high as a walker's shoulder half way in.
      return [...[-1, 1].flatMap((side) => [slab(side * half * 0.84, 0, half * 0.32, deep * 2, ridge * 0.36), slab(side * half * 0.56, 0, half * 0.24, deep * 2, ridge * 0.25, ridge * 0.36)]), slab(0, -deep + 0.1, half * 1.7, 0.2, ridge * 0.8)];
    },
  },
  campFire: {
    variants: 2,
    form: () => ({ footprint: [2.4, 2.4], height: 1.7, hearth: { x: 0, z: 0, flue: 0.7 } }),
    solids: () => [slab(0, 0, FIRE.ring * 1.8, FIRE.ring * 1.8, 0.5)],
  },
  stakeFence: {
    variants: 3,
    form: () => ({ footprint: [FENCE.length + 0.3, 1.2], height: FENCE.height }),
    solids: () => [slab(0, 0, FENCE.length, 0.4, FENCE.height - 0.2)],
  },
  lookoutStand: {
    variants: 2,
    form: () => ({ footprint: [LOOKOUT.half * 2 + 0.9, LOOKOUT.half * 2 + 1.1], height: LOOKOUT.roof }),
    solids: () => [...[-1, 1].flatMap((x) => [-1, 1].map((z) => slab(x * LOOKOUT.half, z * LOOKOUT.half, 0.3, 0.3, LOOKOUT.deck))),
      { ...slab(0, 0, LOOKOUT.half * 2, LOOKOUT.half * 2, 0.16, LOOKOUT.deck - 0.16), walkable: true }],
  },
};

/** The pieces of a camp, as building kinds. */
export const CAMP = Object.freeze(KINDS);
