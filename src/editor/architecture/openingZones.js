import { OPENING_RULES } from './OpeningRules.generated.js';

/** Metres from the middle of a wall to its outer face, where a window says only where its wall is. */
const WALL = 0.15;

/**
 * The room a building's openings need before them, on plan: a strip as wide as each opening and as deep as
 * config/opening-rules.yaml asks.
 *
 * @param {?{ x: number, z: number, face?: number, width: number }} door the main door, in the building's own frame
 * @param {{ x: number, z: number, sill: number, width: number, nx: number, nz: number }[]} windows with their walls' outward normals
 * @returns {{ kind: 'door'|'window', x: number, z: number, sill: number, width: number, depth: number, nx: number, nz: number }[]}
 *   `x`, `z` the strips' middles; what stays below `sill` shuts nothing
 */
export function openingZones(door, windows = [], rules = OPENING_RULES) {
  const strip = (kind, x, z, sill, width, nx, nz) => {
    const { ahead } = rules[kind];
    return { kind, x: x + nx * ahead / 2, z: z + nz * ahead / 2, sill, width, depth: ahead, nx, nz };
  };
  return [
    ...(door ? [strip('door', door.x, door.face ?? door.z, 0, door.width, 0, 1)] : []),
    ...windows.map(({ x, z, sill, width, nx, nz }) => strip('window', x + nx * WALL, z + nz * WALL, sill, width, nx, nz)),
  ];
}
