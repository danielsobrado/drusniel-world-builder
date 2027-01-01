/** Where the flame of each variant of a street lantern hangs, in metres from its foot: across the arm, and up. */
export const LANTERN_FLAMES = Object.freeze([Object.freeze({ out: 0.344, up: 2.05 }), Object.freeze({ out: 0, up: 0.94 })]);

/** The lamps of a town's placements (SettlementPlacements), in world metres. */
export function settlementLamps(placements) {
  return placements.filter(({ kind }) => kind === 'lantern').map(({ variant, x, y, z, rotationY, scale }) => {
    const { out, up } = LANTERN_FLAMES[variant] ?? LANTERN_FLAMES[0];
    return { x: x + Math.cos(rotationY) * out * scale, y: y + up * scale, z: z - Math.sin(rotationY) * out * scale };
  });
}
